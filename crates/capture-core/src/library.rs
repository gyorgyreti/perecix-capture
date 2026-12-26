//! The library: one `.pcapture` file for every picture, in monthly folders inside the user's folder. There is no database
//! beside them: copying the files (or a synced folder) is enough to have the same pictures on another computer.
//!
//! A `.pcapture` is a ZIP: `meta.json` (when, from which app, how large), `doc.json` (what is drawn, see
//! `app/src/editor/doc.ts`), `thumb.png`, and the pictures under `assets/`. Nothing is compressed again, PNGs are already.
//!
//! A video has two files with the same name: the recording itself is an ordinary `.mp4`, never changed after it was made, and
//! its `.pcapture` has the cuts (`app/src/cutter/cuts.ts`) and the height of the sound (`assets/wave`).

use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{self, Cursor, Read, Seek, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

use serde::{Deserialize, Serialize};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::names;

pub const EXTENSION: &str = "pcapture";
pub const FILM: &str = "mp4";
/// The folder of the library in the user's folder.
pub const FOLDER: &str = "Library";
const META: &str = "meta.json";
const DOC: &str = "doc.json";
const THUMB: &str = "thumb.png";
const ASSETS: &str = "assets/";
/// Nothing we write is larger; a file that says so is not ours.
const LARGEST: u64 = 1 << 30;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Meta {
    /// When it was taken (ms).
    pub at: i64,
    /// Size of the finished picture.
    pub w: u32,
    pub h: u32,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub app: String,
    /// Title of the window or the page.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub title: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub url: String,
    /// It is a video.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub film: Option<Film>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Film {
    /// 30 in every second.
    pub pictures: u64,
    pub sound: bool,
    /// Bytes of the recording.
    pub size: u64,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Item {
    /// The file's place in the library with `/` between the parts, or its whole path if it is not in the library.
    pub id: String,
    pub name: String,
    /// Changes with every save: the small picture's address has it, so that a new one is loaded.
    pub version: u64,
    #[serde(flatten)]
    pub meta: Meta,
}

#[derive(Serialize)]
pub struct Opened {
    #[serde(flatten)]
    pub item: Item,
    pub doc: serde_json::Value,
    /// Names of the pictures in it.
    pub assets: Vec<String>,
}

pub struct Library {
    root: PathBuf,
    seen: Mutex<HashMap<PathBuf, (u64, Meta)>>,
}

fn bad(why: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, why)
}

fn asset_ok(name: &str) -> bool {
    !name.is_empty() && name.len() <= 64 && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn part<R: Read + Seek>(zip: &mut ZipArchive<R>, name: &str) -> io::Result<Vec<u8>> {
    let mut f = zip.by_name(name)?;
    if f.size() > LARGEST {
        return Err(bad("too large"));
    }
    let mut out = Vec::with_capacity(f.size() as usize);
    f.by_ref().take(LARGEST).read_to_end(&mut out)?;
    Ok(out)
}

fn open(path: &Path) -> io::Result<ZipArchive<File>> {
    Ok(ZipArchive::new(File::open(path)?)?)
}

fn version(path: &Path) -> u64 {
    let changed = fs::metadata(path).and_then(|m| m.modified()).ok();
    changed.and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64)
}

/// A name that is free for a picture and for its recording too.
fn free_name(dir: &Path, name: &str) -> PathBuf {
    let mut path = names::free_path(dir, name, EXTENSION);
    let mut n = 2;
    while path.exists() || path.with_extension(FILM).exists() {
        path = dir.join(format!("{name} ({n}).{EXTENSION}"));
        n += 1;
    }
    path
}

/// Also to another disk.
pub fn move_file(from: &Path, to: &Path) -> io::Result<()> {
    if fs::rename(from, to).is_ok() {
        return Ok(());
    }
    fs::copy(from, to).inspect_err(|_| {
        let _ = fs::remove_file(to);
    })?;
    fs::remove_file(from)
}

/// Writes the whole file beside the old one first, so that a power cut can't leave half a picture.
pub fn write_atomic(path: &Path, data: &[u8]) -> io::Result<()> {
    let mut name = path.file_name().unwrap_or_default().to_os_string();
    name.push(".new");
    let new = path.with_file_name(name);
    let mut f = File::create(&new)?;
    f.write_all(data)?;
    f.sync_all()?;
    drop(f);
    fs::rename(&new, path).inspect_err(|_| {
        let _ = fs::remove_file(&new);
    })
}

fn pack(meta: &Meta, doc: &[u8], thumb: &[u8], assets: &[(String, Vec<u8>)]) -> io::Result<Vec<u8>> {
    let size = assets.iter().map(|a| a.1.len()).sum::<usize>() + thumb.len() + doc.len() + 4096;
    let mut zip = ZipWriter::new(Cursor::new(Vec::with_capacity(size)));
    let plain = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let mut add = |name: &str, data: &[u8]| -> io::Result<()> {
        zip.start_file(name, plain)?;
        zip.write_all(data)
    };
    add(META, &serde_json::to_vec(meta)?)?;
    add(DOC, doc)?;
    add(THUMB, thumb)?;
    for (name, data) in assets {
        add(&format!("{ASSETS}{name}"), data)?;
    }
    Ok(zip.finish()?.into_inner())
}

impl Library {
    /// `folder`: the user's folder for the pictures.
    pub fn new(folder: &Path) -> Self {
        Self { root: folder.join(FOLDER), seen: Mutex::default() }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// The file of an item. An id can't lead out of the library, unless it is the whole path of a `.pcapture` file.
    pub fn path(&self, id: &str) -> io::Result<PathBuf> {
        let p = Path::new(id);
        if p.extension().is_none_or(|e| !e.eq_ignore_ascii_case(EXTENSION)) {
            return Err(bad("not a picture of the library"));
        }
        if p.is_absolute() {
            return Ok(p.to_path_buf());
        }
        if p.components().all(|c| matches!(c, Component::Normal(_))) {
            Ok(self.root.join(p))
        } else {
            Err(bad("not a picture of the library"))
        }
    }

    fn id(&self, path: &Path) -> String {
        match path.strip_prefix(&self.root) {
            Ok(p) => p.components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/"),
            Err(_) => path.to_string_lossy().into_owned(),
        }
    }

    fn item(&self, path: &Path) -> io::Result<Item> {
        let v = version(path);
        let known = self.seen.lock().unwrap().get(path).filter(|k| k.0 == v).map(|k| k.1.clone());
        let meta = match known {
            Some(m) => m,
            None => {
                let m: Meta = serde_json::from_slice(&part(&mut open(path)?, META)?)?;
                self.seen.lock().unwrap().insert(path.to_path_buf(), (v, m.clone()));
                m
            }
        };
        let name = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
        Ok(Item { id: self.id(path), name, version: v, meta })
    }

    pub fn get(&self, id: &str) -> io::Result<Item> {
        self.item(&self.path(id)?)
    }

    /// Every picture, newest first. A file that can't be read is left out, it must not hide the others.
    pub fn list(&self) -> Vec<Item> {
        let mut out = Vec::new();
        let months = fs::read_dir(&self.root).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_dir());
        for dir in months.chain([self.root.clone()]) {
            for e in fs::read_dir(dir).into_iter().flatten().flatten() {
                let p = e.path();
                if p.extension().is_some_and(|x| x.eq_ignore_ascii_case(EXTENSION)) {
                    out.extend(self.item(&p));
                }
            }
        }
        out.sort_by(|a, b| b.meta.at.cmp(&a.meta.at).then_with(|| b.id.cmp(&a.id)));
        out
    }

    fn month(&self, at: i64) -> io::Result<PathBuf> {
        let dir = self.root.join(names::local(at).format("%Y-%m").to_string());
        fs::create_dir_all(&dir)?;
        Ok(dir)
    }

    /// Takes over a finished recording. `wave`: the height of its sound.
    pub fn create_film(&self, name: &str, meta: &Meta, doc: &serde_json::Value, wave: Vec<u8>, thumb: &[u8], film: &Path) -> io::Result<Item> {
        let path = free_name(&self.month(meta.at)?, name);
        move_file(film, &path.with_extension(FILM))?;
        write_atomic(&path, &pack(meta, &serde_json::to_vec(doc)?, thumb, &[("wave".into(), wave)])?)?;
        self.item(&path)
    }

    /// The recording that belongs to an item.
    pub fn film(&self, id: &str) -> io::Result<PathBuf> {
        let path = self.path(id)?.with_extension(FILM);
        if path.is_file() { Ok(path) } else { Err(io::ErrorKind::NotFound.into()) }
    }

    /// The files of an item.
    pub fn files(&self, id: &str) -> io::Result<Vec<PathBuf>> {
        let path = self.path(id)?;
        let film = self.item(&path).ok().and_then(|i| i.meta.film).and_then(|_| self.film(id).ok());
        Ok([path].into_iter().chain(film).collect())
    }

    /// Saves only the changed document; the pictures stay as they are.
    pub fn store_doc(&self, id: &str, doc: &serde_json::Value) -> io::Result<Item> {
        let o = self.open(id)?;
        self.store(id, doc, &o.assets, vec![], &self.thumb(id)?, (o.item.meta.w, o.item.meta.h))
    }

    pub fn create(&self, name: &str, meta: &Meta, doc: &serde_json::Value, base: (&str, Vec<u8>), thumb: &[u8]) -> io::Result<Item> {
        if !asset_ok(base.0) {
            return Err(bad("name of the picture"));
        }
        let path = free_name(&self.month(meta.at)?, name);
        write_atomic(&path, &pack(meta, &serde_json::to_vec(doc)?, thumb, &[(base.0.to_string(), base.1)])?)?;
        self.item(&path)
    }

    pub fn open(&self, id: &str) -> io::Result<Opened> {
        let path = self.path(id)?;
        let mut zip = open(&path)?;
        let doc = serde_json::from_slice(&part(&mut zip, DOC)?)?;
        let assets = zip.file_names().flatten().filter_map(|n| n.strip_prefix(ASSETS).filter(|n| asset_ok(n)).map(String::from)).collect();
        Ok(Opened { item: self.item(&path)?, doc, assets })
    }

    pub fn asset(&self, id: &str, name: &str) -> io::Result<Vec<u8>> {
        if !asset_ok(name) {
            return Err(bad("name of the picture"));
        }
        part(&mut open(&self.path(id)?)?, &format!("{ASSETS}{name}"))
    }

    pub fn thumb(&self, id: &str) -> io::Result<Vec<u8>> {
        part(&mut open(&self.path(id)?)?, THUMB)
    }

    /// Saves the changed document. `used`: the pictures it still needs, `fresh`: the ones that are not in the file yet.
    pub fn store(&self, id: &str, doc: &serde_json::Value, used: &[String], mut fresh: Vec<(String, Vec<u8>)>, thumb: &[u8], size: (u32, u32)) -> io::Result<Item> {
        let path = self.path(id)?;
        let mut zip = open(&path)?;
        let mut meta: Meta = serde_json::from_slice(&part(&mut zip, META)?)?;
        (meta.w, meta.h) = size;
        fresh.retain(|(n, _)| asset_ok(n));
        for name in used.iter().filter(|n| asset_ok(n)) {
            if !fresh.iter().any(|(n, _)| n == name) {
                fresh.push((name.clone(), part(&mut zip, &format!("{ASSETS}{name}"))?));
            }
        }
        drop(zip);
        write_atomic(&path, &pack(&meta, &serde_json::to_vec(doc)?, thumb, &fresh)?)?;
        self.seen.lock().unwrap().remove(&path);
        self.item(&path)
    }

    pub fn rename(&self, id: &str, name: &str) -> io::Result<Item> {
        let (path, name) = (self.path(id)?, names::clean(name));
        if name.is_empty() {
            return Err(bad("empty name"));
        }
        if path.file_stem().is_some_and(|s| s.to_string_lossy() == name) {
            return self.item(&path);
        }
        let new = free_name(path.parent().unwrap_or(&self.root), &name);
        let film = self.files(id)?.into_iter().nth(1);
        if let Some(f) = &film {
            fs::rename(f, new.with_extension(FILM))?;
        }
        fs::rename(&path, &new).inspect_err(|_| {
            // The two never go by different names.
            if let Some(f) = &film {
                let _ = fs::rename(new.with_extension(FILM), f);
            }
        })?;
        self.item(&new)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn library() -> (tempfile::TempDir, Library) {
        let d = tempfile::tempdir().unwrap();
        let l = Library::new(d.path());
        (d, l)
    }

    fn add(l: &Library, name: &str, at: i64) -> Item {
        let meta = Meta { at, w: 10, h: 20, app: "Sample".into(), ..Meta::default() };
        l.create(name, &meta, &json!({ "v": 1 }), ("base", vec![1, 2, 3]), &[9]).unwrap()
    }

    #[test]
    fn a_picture_is_kept_and_changed() {
        let (_d, l) = library();
        let i = add(&l, "Orders", 1_770_000_000_000);
        assert_eq!((i.name.as_str(), i.id.as_str()), ("Orders", "2026-02/Orders.pcapture"));
        let o = l.open(&i.id).unwrap();
        assert_eq!((o.doc["v"].as_i64(), o.assets), (Some(1), vec!["base".to_string()]));
        assert_eq!(l.asset(&i.id, "base").unwrap(), [1, 2, 3]);

        let s = l.store(&i.id, &json!({ "v": 1, "x": 2 }), &["base".into(), "p2".into()], vec![("p2".into(), vec![7])], &[8], (30, 40)).unwrap();
        assert_eq!((s.meta.w, s.meta.h, s.meta.app.as_str(), s.meta.at), (30, 40, "Sample", i.meta.at));
        assert_eq!((l.asset(&i.id, "base").unwrap(), l.asset(&i.id, "p2").unwrap(), l.thumb(&i.id).unwrap()), (vec![1, 2, 3], vec![7], vec![8]));
        // What is not needed any more goes away.
        l.store(&i.id, &json!({ "v": 1 }), &["p2".into()], vec![], &[8], (30, 40)).unwrap();
        assert!(l.asset(&i.id, "base").is_err());
        // A missing picture must not cost the saved one.
        assert!(l.store(&i.id, &json!({}), &["gone".into()], vec![], &[], (1, 1)).is_err());
        assert_eq!(l.asset(&i.id, "p2").unwrap(), [7]);
    }

    #[test]
    fn the_list_is_newest_first_and_skips_damaged_files() {
        let (_d, l) = library();
        assert!(l.list().is_empty());
        let a = add(&l, "a", 1_770_000_000_000);
        let b = add(&l, "a", 1_770_000_000_001);
        let c = add(&l, "c", 1_780_000_000_000);
        assert_eq!(b.name, "a (2)");
        fs::write(l.root().join("2026-02/broken.pcapture"), "nothing").unwrap();
        fs::write(l.root().join("2026-02/other.txt"), "nothing").unwrap();
        assert_eq!(l.list().iter().map(|i| i.id.clone()).collect::<Vec<_>>(), [c.id, b.id, a.id]);
    }

    #[test]
    fn renaming_keeps_the_picture() {
        let (_d, l) = library();
        let (a, _) = (add(&l, "a", 1), add(&l, "b", 1));
        let r = l.rename(&a.id, "b").unwrap();
        assert_eq!(r.name, "b (2)");
        assert!(l.get(&a.id).is_err() && l.asset(&r.id, "base").is_ok());
        assert_eq!(l.rename(&r.id, "x/../y").unwrap().name, "x .. y");
        assert!(l.rename(&r.id, "...").is_err());
    }

    #[test]
    fn a_video_has_two_files_with_one_name() {
        let (d, l) = library();
        let recorded = d.path().join("recorded.mp4");
        let film = || {
            fs::write(&recorded, "film").unwrap();
            let meta = Meta { at: 1_770_000_000_000, film: Some(Film { pictures: 90, sound: true, size: 4 }), ..Meta::default() };
            l.create_film("Clip", &meta, &json!({ "v": 1 }), vec![5, 6], &[9], &recorded).unwrap()
        };
        let (a, b) = (film(), film());
        assert_eq!((a.name.as_str(), b.name.as_str(), recorded.exists()), ("Clip", "Clip (2)", false));
        assert_eq!((l.asset(&a.id, "wave").unwrap(), fs::read(l.film(&a.id).unwrap()).unwrap()), (vec![5, 6], b"film".to_vec()));
        let c = l.store_doc(&a.id, &json!({ "v": 1, "cuts": [[1, 2]] })).unwrap();
        assert_eq!((c.meta.film, l.open(&a.id).unwrap().doc["cuts"][0][1].as_i64()), (a.meta.film, Some(2)));
        assert_eq!((l.asset(&a.id, "wave").unwrap(), l.thumb(&a.id).unwrap()), (vec![5, 6], vec![9]));

        let r = l.rename(&a.id, "Clip (2)").unwrap();
        assert_eq!((r.name.as_str(), l.files(&r.id).unwrap().len()), ("Clip (2) (2)", 2));
        assert!(l.film(&a.id).is_err() && l.film("../x.pcapture").is_err());
        // Somebody's own video beside a picture is not ours.
        let p = add(&l, "Picture", 1_770_000_000_000);
        fs::write(l.path(&p.id).unwrap().with_extension(FILM), "not ours").unwrap();
        assert_eq!(l.files(&p.id).unwrap().len(), 1);
        assert_eq!(add(&l, "Picture", 1_770_000_000_000).name, "Picture (2)");
    }

    #[test]
    fn an_id_can_not_lead_elsewhere() {
        let (_d, l) = library();
        for id in ["../x.pcapture", "a/../../x.pcapture", "a.png", "", "/etc/passwd"] {
            assert!(l.path(id).is_err(), "{id}");
        }
        let i = add(&l, "a", 1);
        assert!(l.asset(&i.id, "../meta").is_err());
        let whole = l.path(&i.id).unwrap();
        #[cfg(unix)]
        assert_eq!(l.open(whole.to_str().unwrap()).unwrap().item.name, "a");
        let _ = whole;
    }
}

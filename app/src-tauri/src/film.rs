//! The finished videos: playing them in the cutter, and saving what is kept of them as MP4 or GIF.

use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use capture_core::library::move_file;
use capture_core::{names, Item, Meta};
use capture_video::{Export, Over, Trouble, What};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use tauri::http::{header, Response, StatusCode};
use tauri::{AppHandle, Emitter, Manager};

use crate::state::{self, App};
use crate::{capture, files};

/// How wide the smaller ones are at most.
const SMALL: u32 = 1280;
const SMALL_GIF: u32 = 640;
/// The player asks for the file in parts; no more is given at once.
const PART: u64 = 2 << 20;
/// Small pictures of the time line that are remembered.
const FRAMES: usize = 600;

type Frames = HashMap<(PathBuf, u64, u32), Arc<Vec<u8>>>;

#[derive(Default)]
pub struct Films {
    /// Those being saved: setting it stops one.
    saving: Mutex<HashMap<String, Arc<AtomicBool>>>,
    /// Where each was saved last.
    saved: Mutex<HashMap<String, PathBuf>>,
    frames: Mutex<Frames>,
    /// Only one is made at a time: the player needs the processor too.
    making: Mutex<()>,
}

#[derive(Debug, Deserialize)]
pub struct Order {
    pub id: String,
    /// The parts kept: the first picture and the one after the last.
    pub keep: Vec<(u64, u64)>,
    pub gif: bool,
    pub small: bool,
    pub sound: bool,
    /// Empty: that of the item.
    #[serde(default)]
    pub name: String,
    /// What is drawn on it, the lowest first.
    #[serde(default)]
    pub over: Vec<Laid>,
}

/// One thing over the video, as `app/src/cutter/layers.ts` made it.
#[derive(Debug, Deserialize)]
pub struct Laid {
    pub from: u64,
    pub to: u64,
    pub hides: bool,
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
    /// drawn | blur | mosaic
    pub kind: String,
    #[serde(default)]
    pub block: f64,
    /// The name its picture was sent with before (`item_part`).
    #[serde(default)]
    pub part: String,
}

/// Takes the pictures that were sent for it, so they don't stay in the memory whatever happens next.
fn over(app: &AppHandle, o: &Order) -> Result<Vec<Over>, String> {
    let st = app.state::<App>();
    let mut parts = st.parts.lock();
    let mut out = Vec::with_capacity(o.over.len());
    let mut lost = false;
    for l in &o.over {
        let what = match l.kind.as_str() {
            "blur" => What::Blur,
            "mosaic" => What::Mosaic,
            _ => What::Drawn(parts.remove(&(o.id.clone(), l.part.clone())).unwrap_or_else(|| {
                lost = true;
                Vec::new()
            })),
        };
        out.push(Over { from: l.from, to: l.to, hides: l.hides, x: l.x, y: l.y, w: l.w, h: l.h, block: l.block, what });
    }
    // Something that should be covered would be seen.
    if lost { Err(st.tr("e_film")) } else { Ok(out) }
}

#[derive(Clone, Debug, Serialize)]
pub struct Saved {
    /// Of the file.
    pub name: String,
    pub size: u64,
}

fn text(e: impl std::fmt::Display) -> String {
    e.to_string()
}

pub fn save(app: &AppHandle, o: &Order) -> Result<Saved, String> {
    let st = app.state::<App>();
    let over = over(app, o)?;
    let (from, item) = (st.library().film(&o.id).map_err(|_| st.tr("e_gone"))?, st.library().get(&o.id).map_err(text)?);
    let dir = state::film_folder(app, &st.settings.lock().clone());
    let name = Some(names::clean(&o.name)).filter(|n| !n.is_empty()).unwrap_or(item.name);
    std::fs::create_dir_all(&dir).map_err(|_| st.tr("e_film_folder"))?;
    let path = names::free_path(&dir, &name, if o.gif { "gif" } else { "mp4" });
    if File::create(&path).is_err() {
        return Err(st.tr("e_film_folder"));
    }
    let _ = std::fs::remove_file(&path);
    // Made in a folder of its own: the Mac's encoder leaves files of its own beside it, and nobody finds half a video.
    let own = st.data_dir.join("saving").join(capture::now().to_string());
    std::fs::create_dir_all(&own).map_err(text)?;
    let part = own.join(if o.gif { "video.gif" } else { "video.mp4" });

    let stop = Arc::new(AtomicBool::new(false));
    if let Some(old) = st.films.saving.lock().insert(o.id.clone(), stop.clone()) {
        old.store(true, Ordering::Relaxed);
    }
    let e = Export { keep: o.keep.clone(), gif: o.gif, width: o.small.then_some(if o.gif { SMALL_GIF } else { SMALL }), sound: o.sound, over };
    let mut told = Instant::now();
    let done = capture_video::export(&from, &e, &part, &mut |p| {
        if told.elapsed() > Duration::from_millis(100) || p >= 1.0 {
            told = Instant::now();
            let _ = app.emit("film", serde_json::json!({ "id": o.id, "done": p }));
        }
        !stop.load(Ordering::Relaxed)
    });
    {
        let mut all = st.films.saving.lock();
        if all.get(&o.id).is_some_and(|s| Arc::ptr_eq(s, &stop)) {
            all.remove(&o.id);
        }
    }
    // The name may have been taken meanwhile.
    let path = names::free_path(&dir, &name, if o.gif { "gif" } else { "mp4" });
    let done = done.and_then(|()| move_file(&part, &path).map_err(Trouble::from));
    let _ = std::fs::remove_dir_all(&own);
    if let Err(t) = done {
        eprintln!("saving a video: {t}");
        return Err(match t {
            Trouble::Stopped => "stopped".into(),
            Trouble::NoSpace => st.tr("e_film_space"),
            _ => st.tr("e_film"),
        });
    }
    let size = std::fs::metadata(&path).map_or(0, |m| m.len());
    let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    st.films.saved.lock().insert(o.id.clone(), path);
    Ok(Saved { name, size })
}

pub fn stop(app: &AppHandle, id: &str) {
    if let Some(s) = app.state::<App>().films.saving.lock().get(id) {
        s.store(true, Ordering::Relaxed);
    }
}

/// The file it was saved to last.
pub fn saved(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    let st = app.state::<App>();
    let found = st.films.saved.lock().get(id).filter(|p| p.is_file()).cloned();
    found.ok_or_else(|| st.tr("e_gone"))
}

/// One picture of it becomes a picture of the library.
pub fn picture(app: &AppHandle, id: &str, n: u64) -> Result<Item, String> {
    let st = app.state::<App>();
    let (l, film) = (st.library(), st.library().film(id).map_err(text)?);
    let o = l.open(id).map_err(text)?;
    let p = capture_video::picture(&film, n).map_err(text)?;
    let m = o.item.meta;
    let meta = Meta { at: capture::now(), w: p.w, h: p.h, film: None, ..m };
    let (tenths, zoom) = (n * 10 / u64::from(capture_video::FPS), o.doc["zoom"].as_f64().unwrap_or(1.0));
    let name = format!("{} {}.{:02}.{}", o.item.name, tenths / 600, tenths / 10 % 60, tenths % 10);
    capture::keep(app, &p, zoom, &names::clean(&name), meta).map_err(text)
}

pub fn copy(app: &AppHandle, id: &str) -> Result<(), String> {
    files::copy_file(&app.state::<App>().library().film(id).map_err(text)?)
}

/// `@film/<id>`: the recording for the player, in the parts it asks for.
pub fn stream(app: &AppHandle, id: &str, range: Option<&str>) -> Response<Vec<u8>> {
    let read = || -> Option<Response<Vec<u8>>> {
        let mut f = File::open(app.state::<App>().library().film(id).ok()?).ok()?;
        let all = f.metadata().ok()?.len();
        let (from, to) = part(range, all)?;
        let mut data = vec![0; (to - from + 1) as usize];
        f.seek(SeekFrom::Start(from)).ok()?;
        f.read_exact(&mut data).ok()?;
        Response::builder()
            .status(StatusCode::PARTIAL_CONTENT)
            .header(header::CONTENT_TYPE, "video/mp4")
            .header(header::ACCEPT_RANGES, "bytes")
            .header(header::CONTENT_RANGE, format!("bytes {from}-{to}/{all}"))
            .header(header::CONTENT_LENGTH, data.len())
            .body(data)
            .ok()
    };
    read().unwrap_or_else(|| Response::builder().status(StatusCode::NOT_FOUND).body(vec![]).unwrap_or_default())
}

/// The first and the last byte of `bytes=10-20`, `bytes=10-` or `bytes=-10`.
fn part(range: Option<&str>, all: u64) -> Option<(u64, u64)> {
    let last = all.checked_sub(1)?;
    let (from, to) = match range.and_then(|r| r.trim().strip_prefix("bytes=")).and_then(|r| r.split(',').next()?.split_once('-')) {
        Some(("", n)) => (all.saturating_sub(n.trim().parse().ok()?), last),
        Some((a, "")) => (a.trim().parse().ok()?, last),
        Some((a, b)) => (a.trim().parse().ok()?, b.trim().parse::<u64>().ok()?.min(last)),
        None => (0, last),
    };
    (from <= to).then_some((from, to.min(from + PART - 1)))
}

/// `@frame/<number>/<height>/<id>`: a small picture for the time line.
pub fn frame(app: &AppHandle, about: &str) -> Option<Arc<Vec<u8>>> {
    let mut parts = about.splitn(3, '/');
    let (n, h, id) = (parts.next()?.parse().ok()?, parts.next()?.parse::<u32>().ok()?.clamp(16, 400), parts.next()?);
    let st = app.state::<App>();
    let film = st.library().film(id).ok()?;
    let key = (film.clone(), n, h);
    let known = || st.films.frames.lock().get(&key).cloned();
    if let Some(f) = known() {
        return Some(f);
    }
    let _one = st.films.making.lock();
    if let Some(f) = known() {
        return Some(f);
    }
    let p = capture_video::picture(&film, n).ok()?;
    let f = Arc::new(p.small((p.w.max(p.h) * h).div_ceil(p.h)).png());
    let mut all = st.films.frames.lock();
    if all.len() >= FRAMES {
        all.clear();
    }
    all.insert(key, f.clone());
    Some(f)
}

#[cfg(test)]
mod tests {
    use super::part;

    #[test]
    fn parts_of_a_file() {
        assert_eq!(part(Some("bytes=0-1"), 100), Some((0, 1)));
        assert_eq!(part(Some("bytes=10-"), 100), Some((10, 99)));
        assert_eq!(part(Some("bytes=10-500"), 100), Some((10, 99)));
        assert_eq!(part(Some("bytes=-10"), 100), Some((90, 99)));
        assert_eq!(part(None, 100), Some((0, 99)));
        assert_eq!(part(Some("bytes=0-"), 10 << 20), Some((0, super::PART - 1)));
        for bad in ["bytes=100-", "bytes=9-3", "bytes=x-1"] {
            assert_eq!(part(Some(bad), 100), None, "{bad}");
        }
        assert_eq!(part(None, 0), None);
    }
}

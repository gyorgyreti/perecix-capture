//! The Chrome extension comes with the app: it is unpacked into a folder that stays there, and Chrome loads it from that.
//! Only the user can tell Chrome to do so; the settings show how. A newer app refreshes the folder when it starts, and the
//! extension notices it by itself (`app/extension/src/background.ts`).

use std::path::{Path, PathBuf};
use std::{fs, io};

use capture_core::library::write_atomic;
use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::state::App;

include!(concat!(env!("OUT_DIR"), "/extension.rs"));

#[derive(Serialize)]
pub struct Extension {
    folder: PathBuf,
    /// It is unpacked. Whether Chrome has loaded it is not known.
    ready: bool,
}

pub fn folder(app: &AppHandle) -> PathBuf {
    app.state::<App>().data_dir.join("Chrome extension")
}

fn ready(dir: &Path) -> bool {
    dir.join("manifest.json").is_file()
}

pub fn look(app: &AppHandle) -> Extension {
    let folder = folder(app);
    Extension { ready: ready(&folder), folder }
}

/// Writes what is missing or different. The files in `lib` have other names in every version: the earlier ones are deleted.
pub fn unpack(dir: &Path) -> io::Result<()> {
    for (name, data) in FILES {
        let path = dir.join(name);
        if fs::read(&path).is_ok_and(|now| now == *data) {
            continue;
        }
        fs::create_dir_all(path.parent().unwrap_or(dir))?;
        write_atomic(&path, data)?;
    }
    for f in fs::read_dir(dir.join("lib"))?.flatten() {
        let name = format!("lib/{}", f.file_name().to_string_lossy());
        if FILES.iter().all(|(n, _)| *n != name) {
            fs::remove_file(f.path())?;
        }
    }
    Ok(())
}

/// At every start: only a folder the user has asked for.
pub fn refresh(app: &AppHandle) {
    let dir = folder(app);
    if ready(&dir) {
        if let Err(e) = unpack(&dir) {
            eprintln!("the Chrome extension could not be refreshed: {e}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_is_unpacked_and_refreshed() {
        let dir = std::env::temp_dir().join(format!("perecix-extension-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        assert!(!ready(&dir));
        unpack(&dir).unwrap();
        let manifest = fs::read_to_string(dir.join("manifest.json")).unwrap();
        assert!(ready(&dir) && manifest.contains(&format!("\"version\": \"{}\"", env!("CARGO_PKG_VERSION"))));
        for needed in ["background.js", "popup.html", "editor.html", "icons/128.png", "_locales/hu/messages.json"] {
            assert!(dir.join(needed).is_file(), "{needed}");
        }

        // As an earlier version has left it, with a file of the user's own.
        fs::write(dir.join("manifest.json"), "{}").unwrap();
        fs::write(dir.join("lib/earlier.js"), "1").unwrap();
        fs::write(dir.join("mine.txt"), "1").unwrap();
        fs::remove_file(dir.join("popup.html")).unwrap();
        unpack(&dir).unwrap();
        assert_eq!(fs::read_to_string(dir.join("manifest.json")).unwrap(), manifest);
        assert!(dir.join("popup.html").is_file() && dir.join("mine.txt").is_file() && !dir.join("lib/earlier.js").exists());
        fs::remove_dir_all(&dir).unwrap();
    }
}

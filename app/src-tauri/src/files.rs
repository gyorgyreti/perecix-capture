//! Files and the clipboard.

use std::borrow::Cow;
use std::path::{Path, PathBuf};

use capture_core::names;
use capture_screen::Picture;
use tauri::{AppHandle, Manager};

use crate::state::{self, App};

pub fn copy(p: &Picture) -> Result<(), String> {
    let image = arboard::ImageData { width: p.w as usize, height: p.h as usize, bytes: Cow::Borrowed(&p.data) };
    arboard::Clipboard::new().and_then(|mut c| c.set_image(image)).map_err(|e| e.to_string())
}

/// The file itself: it can be pasted into a folder, a mail or a chat.
pub fn copy_file(p: &Path) -> Result<(), String> {
    arboard::Clipboard::new().and_then(|mut c| c.set().file_list(&[p])).map_err(|e| e.to_string())
}

pub fn pasted() -> Option<Picture> {
    let i = arboard::Clipboard::new().ok()?.get_image().ok()?;
    Some(Picture { w: u32::try_from(i.width).ok()?, h: u32::try_from(i.height).ok()?, data: i.bytes.into_owned() })
}

/// The Mac's web view can't write WebP, it sends a PNG instead.
pub fn as_wanted(data: Vec<u8>, format: &str) -> Result<Vec<u8>, String> {
    if format != "webp" || !data.starts_with(b"\x89PNG") {
        return Ok(data);
    }
    let p = Picture::from_png(&data).ok_or("bad PNG")?;
    let mut out = Vec::new();
    image_webp::WebPEncoder::new(&mut out).encode(&p.data, p.w, p.h, image_webp::ColorType::Rgba8).map_err(|e| e.to_string())?;
    Ok(out)
}

pub fn format_ok(format: &str) -> bool {
    ["png", "jpg", "webp", "pdf"].contains(&format)
}

/// Where the finished picture goes without asking: beside the library, or over the file saved from the same picture.
pub fn place(app: &AppHandle, id: &str, format: &str) -> std::io::Result<PathBuf> {
    let st = app.state::<App>();
    if let Some(p) = st.saved.lock().get(&(id.to_string(), format.to_string())).filter(|p| p.exists()) {
        return Ok(p.clone());
    }
    let dir = state::folder(app, &st.settings.lock().clone());
    std::fs::create_dir_all(&dir)?;
    let name = st.library().get(id)?.name;
    Ok(names::free_path(&dir, &name, format))
}

/// A picture for dragging into another program: a file of its own in a folder that is emptied at every start.
pub fn drag_dir(app: &AppHandle) -> PathBuf {
    app.path().app_cache_dir().unwrap_or_else(|_| std::env::temp_dir()).join("drag")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn webp_is_made_only_when_needed() {
        let p = Picture { w: 2, h: 1, data: vec![1, 2, 3, 255, 4, 5, 6, 7] };
        let w = as_wanted(p.png(), "webp").unwrap();
        assert_eq!((&w[..4], &w[8..12]), (&b"RIFF"[..], &b"WEBP"[..]));
        assert_eq!(as_wanted(p.png(), "png").unwrap(), p.png());
        assert_eq!(as_wanted(w.clone(), "webp").unwrap(), w);
    }
}

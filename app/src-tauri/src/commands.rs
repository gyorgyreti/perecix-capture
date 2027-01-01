//! What the interface can ask. Every command that writes is given an item of the library or a place chosen by the user.

use std::collections::HashMap;
use std::path::PathBuf;

use capture_core::names;
use capture_core::{Item, Meta, Opened};
use capture_screen::Picture;
use percent_encoding::percent_decode_str;
use perecix_desktop::autostart;
use perecix_desktop::updater::{self, UpdateInfo};
use serde::Serialize;
use serde_json::Value;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::capture::{self, Begin, Choice};
use crate::state::{self, App, Info, View};
use crate::film::{self, Order, Saved};
use crate::{extension, files, hotkeys, video, windows, NAME};

type Said<T> = Result<T, String>;

fn text(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// Bytes sent as they are, with their description in the headers.
fn sent<'a>(r: &'a Request) -> Said<&'a [u8]> {
    match r.body() {
        InvokeBody::Raw(b) => Ok(b),
        InvokeBody::Json(_) => Err("bytes expected".into()),
    }
}
fn header(r: &Request, name: &str) -> String {
    r.headers().get(name).and_then(|v| v.to_str().ok()).map(|v| percent_decode_str(v).decode_utf8_lossy().into_owned()).unwrap_or_default()
}

// ---- State and settings

#[tauri::command]
pub fn get_info(app: AppHandle) -> Info {
    state::info(&app)
}

#[tauri::command]
pub fn set_settings(app: AppHandle, patch: Value) -> Said<Info> {
    let next = app.state::<App>().settings.lock().patched(&patch)?;
    state::change(&app, |s| *s = next)?;
    Ok(state::info(&app))
}

#[tauri::command]
pub fn hotkey_ok(combo: String) -> bool {
    hotkeys::parse(&combo).is_some()
}

#[tauri::command]
pub fn pause_hotkeys(app: AppHandle, on: bool) {
    hotkeys::pause(&app, on);
}

/// Where Windows lets go of Print Screen.
#[tauri::command]
pub fn keyboard_settings(app: AppHandle) -> Said<()> {
    app.opener().open_url("ms-settings:easeofaccess-keyboard", None::<&str>).map_err(text)
}

#[tauri::command]
pub async fn choose_folder(app: AppHandle, window: WebviewWindow) -> Said<Info> {
    let now = state::folder(&app, &app.state::<App>().settings.lock().clone());
    let picked = app.dialog().file().set_parent(&window).set_directory(now).blocking_pick_folder();
    if let Some(p) = picked.and_then(|p| p.into_path().ok()) {
        state::change(&app, |s| s.folder = p.to_string_lossy().into_owned())?;
    }
    Ok(state::info(&app))
}

#[tauri::command]
pub fn open_folder(app: AppHandle) -> Said<()> {
    let dir = state::folder(&app, &app.state::<App>().settings.lock().clone());
    std::fs::create_dir_all(&dir).map_err(text)?;
    app.opener().open_path(dir.to_string_lossy(), None::<&str>).map_err(text)
}

#[tauri::command]
pub fn sample_name(app: AppHandle, pattern: String) -> String {
    let n = app.state::<App>().settings.lock().number;
    names::from_pattern(&pattern, &names::Facts { at: capture::now(), app: "Chrome", title: "Perecix", number: n })
}

#[tauri::command]
pub fn get_autostart(app: AppHandle) -> bool {
    autostart::is_enabled(&app, NAME)
}

#[tauri::command]
pub fn set_autostart(app: AppHandle, on: bool) -> Said<bool> {
    autostart::set(&app, NAME, on).map_err(|_| app.state::<App>().tr("e_autostart"))?;
    Ok(autostart::is_enabled(&app, NAME))
}

/// The fonts a text can be written with.
#[tauri::command]
pub fn fonts() -> Vec<String> {
    crate::native::fonts()
}

/// Where Perecix Notes can be got from.
#[tauri::command]
pub fn notes_page(app: AppHandle) -> Said<()> {
    let lang = app.state::<App>().lang().code();
    app.opener().open_url(format!("https://perecix.hu/notes/?lang={lang}"), None::<&str>).map_err(text)
}

// ---- The Chrome extension

#[tauri::command]
pub fn extension(app: AppHandle) -> extension::Extension {
    extension::look(&app)
}

#[tauri::command]
pub async fn extension_unpack(app: AppHandle) -> Said<extension::Extension> {
    extension::unpack(&extension::folder(&app)).map_err(|e| format!("{} ({e})", app.state::<App>().tr("e_extension")))?;
    Ok(extension::look(&app))
}

#[tauri::command]
pub async fn extension_show(app: AppHandle) -> Said<()> {
    app.opener().reveal_item_in_dir(extension::folder(&app)).map_err(text)
}

// ---- The Mac's permission

#[tauri::command]
pub fn permission() -> bool {
    capture_screen::allowed()
}

#[tauri::command]
pub fn permission_settings(app: AppHandle) -> Said<()> {
    capture_screen::ask();
    if cfg!(target_os = "macos") {
        app.opener().open_url("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture", None::<&str>).map_err(text)?;
    }
    Ok(())
}

/// Deletes only this app's own permission, so that the system asks again.
#[tauri::command]
pub fn permission_repair(app: AppHandle) -> Said<()> {
    #[cfg(target_os = "macos")]
    std::process::Command::new("/usr/bin/tccutil").args(["reset", "ScreenCapture", &app.config().identifier]).status().map_err(text)?;
    permission_settings(app)
}

#[tauri::command]
pub fn restart(app: AppHandle) {
    app.restart();
}

#[tauri::command]
pub fn quit(app: AppHandle) {
    app.exit(0);
}

// ---- Capturing

#[tauri::command]
pub fn capture(app: AppHandle, kind: String, delay: u32, hide: bool) {
    capture::start(&app, &kind, delay, hide);
}

#[tauri::command]
pub fn capture_begin(app: AppHandle, index: usize) -> Option<Begin> {
    capture::begun(&app, index)
}

#[tauri::command]
pub async fn capture_frame(app: AppHandle, index: usize) -> Said<Response> {
    let p = capture::frame(&app, index).ok_or("no picture")?;
    Ok(Response::new(p.data.clone()))
}

#[tauri::command]
pub fn capture_painted(app: AppHandle, index: usize) {
    capture::painted(&app, index);
}

#[tauri::command]
pub fn capture_choose(app: AppHandle, choice: Choice) {
    capture::choose(&app, choice);
}

#[tauri::command]
pub fn countdown_left(app: AppHandle) -> u64 {
    capture::left(&app)
}

#[tauri::command]
pub fn capture_cancel(app: AppHandle) {
    capture::stop(&app);
}

// ---- Recording a video

#[tauri::command]
pub async fn video_view(app: AppHandle) -> video::View {
    video::view(&app)
}

#[tauri::command]
pub fn video_level(app: AppHandle) -> video::Level {
    video::level(&app)
}

#[tauri::command]
pub fn video_fit(app: AppHandle, w: f64, h: f64) {
    video::fit(&app, w, h);
}

/// Turns the microphone on: the Mac asks the user about it at the first time.
#[tauri::command]
pub async fn video_microphone(app: AppHandle) -> Said<bool> {
    let ok = tauri::async_runtime::spawn_blocking(capture_video::ask_microphone).await.map_err(text)?;
    if ok {
        state::change(&app, |s| s.video.microphone = true)?;
    } else if cfg!(target_os = "macos") && capture_video::microphone() == capture_video::Microphone::Denied {
        app.opener().open_url("x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone", None::<&str>).map_err(text)?;
    }
    Ok(ok)
}

#[tauri::command]
pub fn video_begin(app: AppHandle) {
    video::begin(&app);
}

#[tauri::command]
pub fn video_pause(app: AppHandle, on: bool) {
    video::pause(&app, on);
}

#[tauri::command]
pub fn video_finish(app: AppHandle) {
    video::finish(&app);
}

#[tauri::command]
pub fn video_discard(app: AppHandle) {
    video::discard(&app);
}

#[tauri::command]
pub fn video_cancel(app: AppHandle) {
    video::cancel(&app);
}

// ---- Cutting and saving it

#[tauri::command]
pub async fn film_store(app: AppHandle, id: String, doc: Value) -> Said<Item> {
    app.state::<App>().library().store_doc(&id, &doc).map_err(text)
}

#[tauri::command]
pub async fn film_save(app: AppHandle, order: Order) -> Said<Saved> {
    tauri::async_runtime::spawn_blocking(move || film::save(&app, &order)).await.map_err(text)?
}

#[tauri::command]
pub fn film_stop(app: AppHandle, id: String) {
    film::stop(&app, &id);
}

#[tauri::command]
pub async fn film_show(app: AppHandle, id: String) -> Said<()> {
    app.opener().reveal_item_in_dir(film::saved(&app, &id)?).map_err(text)
}

/// `saved`: what was saved last, otherwise the recording itself.
#[tauri::command]
pub async fn film_copy(app: AppHandle, id: String, saved: bool) -> Said<()> {
    if saved { files::copy_file(&film::saved(&app, &id)?) } else { film::copy(&app, &id) }
}

/// The whole recording, in the computer's own player.
#[tauri::command]
pub async fn film_open(app: AppHandle, id: String) -> Said<()> {
    let film = app.state::<App>().library().film(&id).map_err(|_| app.state::<App>().tr("e_gone"))?;
    app.opener().open_path(film.to_string_lossy(), None::<&str>).map_err(text)
}

#[tauri::command]
pub async fn film_picture(app: AppHandle, id: String, n: u64) -> Said<Item> {
    tauri::async_runtime::spawn_blocking(move || film::picture(&app, &id, n)).await.map_err(text)?
}

#[tauri::command]
pub async fn film_folder(app: AppHandle, window: WebviewWindow) -> Said<Info> {
    let mut now = state::film_folder(&app, &app.state::<App>().settings.lock().clone());
    while !now.is_dir() && now.pop() {}
    let picked = app.dialog().file().set_parent(&window).set_directory(now).blocking_pick_folder();
    if let Some(p) = picked.and_then(|p| p.into_path().ok()) {
        state::change(&app, |s| s.film.folder = p.to_string_lossy().into_owned())?;
    }
    Ok(state::info(&app))
}

// ---- The windows

#[tauri::command]
pub fn start_view(st: State<App>) -> View {
    st.start.lock().clone()
}

/// The page is drawn: an empty white window is never seen.
#[tauri::command]
pub fn ready(window: WebviewWindow) {
    if window.label() == "main" {
        let _ = window.show();
        let _ = window.set_focus();
    } else {
        crate::native::show_quiet(&window);
    }
}

#[tauri::command]
pub fn open_view(app: AppHandle, name: String, id: Option<String>) {
    let name = ["library", "settings", "editor"].into_iter().find(|n| *n == name).unwrap_or("library");
    windows::open_main(&app, name, id);
}

#[tauri::command]
pub fn preview_item(st: State<App>) -> Said<Item> {
    let id = st.preview.lock().clone().ok_or("no picture")?;
    st.library().get(&id).map_err(text)
}

#[tauri::command]
pub fn preview_close(app: AppHandle) {
    windows::close(&app, "preview");
}

// ---- The library

#[tauri::command]
pub async fn items(app: AppHandle) -> Vec<Item> {
    app.state::<App>().library().list()
}

#[tauri::command]
pub async fn item_get(app: AppHandle, id: String) -> Said<Item> {
    app.state::<App>().library().get(&id).map_err(|_| app.state::<App>().tr("e_gone"))
}

#[tauri::command]
pub async fn item_open(app: AppHandle, id: String) -> Said<Opened> {
    app.state::<App>().library().open(&id).map_err(|_| app.state::<App>().tr("e_gone"))
}

#[tauri::command]
pub async fn item_asset(app: AppHandle, id: String, name: String) -> Said<Response> {
    app.state::<App>().library().asset(&id, &name).map(Response::new).map_err(text)
}

/// A picture from outside becomes an item of its own.
#[tauri::command]
pub async fn item_add(app: AppHandle, request: Request<'_>) -> Said<Item> {
    let p = Picture::from_png(sent(&request)?).ok_or("bad PNG")?;
    let (at, name) = (capture::now(), names::clean(&header(&request, "name")));
    let name = if name.is_empty() { names::from_pattern("", &names::Facts { at, app: "", title: "", number: 0 }) } else { name };
    capture::keep(&app, &p, 1.0, &name, Meta { at, w: p.w, h: p.h, ..Meta::default() }).map_err(text)
}

/// The document's new pictures and its small picture come one by one before `item_store`.
#[tauri::command]
pub async fn item_part(app: AppHandle, request: Request<'_>) -> Said<()> {
    let key = (header(&request, "id"), header(&request, "name"));
    app.state::<App>().parts.lock().insert(key, sent(&request)?.to_vec());
    Ok(())
}

#[tauri::command]
pub async fn item_store(app: AppHandle, id: String, doc: Value, used: Vec<String>, size: (u32, u32)) -> Said<Item> {
    let st = app.state::<App>();
    let mut mine: HashMap<String, Vec<u8>> = {
        let mut all = st.parts.lock();
        let (own, rest) = std::mem::take(&mut *all).into_iter().partition::<HashMap<_, _>, _>(|(k, _)| k.0 == id);
        *all = rest;
        own.into_iter().map(|(k, v)| (k.1, v)).collect()
    };
    let thumb = mine.remove("thumb.png").ok_or("no small picture")?;
    let item = st.library().store(&id, &doc, &used, mine.into_iter().collect(), &thumb, size).map_err(text)?;
    state::library_changed(&app);
    Ok(item)
}

#[tauri::command]
pub async fn item_rename(app: AppHandle, id: String, name: String) -> Said<Item> {
    let item = app.state::<App>().library().rename(&id, &name).map_err(text)?;
    state::library_changed(&app);
    Ok(item)
}

#[tauri::command]
pub async fn item_trash(app: AppHandle, id: String) -> Said<()> {
    let files = app.state::<App>().library().files(&id).map_err(text)?;
    trash::delete_all(files).map_err(text)?;
    state::library_changed(&app);
    Ok(())
}

#[tauri::command]
pub async fn item_show(app: AppHandle, id: String) -> Said<()> {
    let path = app.state::<App>().library().path(&id).map_err(text)?;
    app.opener().reveal_item_in_dir(path).map_err(text)
}

// ---- Saving, clipboard, print, drag

#[derive(Serialize)]
pub struct Pasted {
    text: Option<String>,
    picture: bool,
}

#[tauri::command]
pub async fn save_file(app: AppHandle, window: WebviewWindow, request: Request<'_>) -> Said<Option<String>> {
    let (id, format) = (header(&request, "id"), header(&request, "format"));
    if !files::format_ok(&format) {
        return Err("unknown format".into());
    }
    let mut path = files::place(&app, &id, &format).map_err(text)?;
    if header(&request, "ask") == "1" {
        let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let dialog = app.dialog().file().set_parent(&window).add_filter(format.to_uppercase(), &[&format]);
        let picked = dialog.set_directory(path.parent().unwrap_or(&path)).set_file_name(name).blocking_save_file();
        let Some(p) = picked.and_then(|p| p.into_path().ok()) else { return Ok(None) };
        path = p;
    }
    let data = files::as_wanted(sent(&request)?.to_vec(), &format)?;
    std::fs::write(&path, data).map_err(|_| app.state::<App>().tr("e_file"))?;
    let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    app.state::<App>().saved.lock().insert((id, format), path);
    Ok(Some(name))
}

#[tauri::command]
pub async fn copy_picture(request: Request<'_>) -> Said<()> {
    files::copy(&Picture::from_png(sent(&request)?).ok_or("bad PNG")?)
}

#[tauri::command]
pub async fn copy_text(text: String) -> Said<()> {
    arboard::Clipboard::new().and_then(|mut c| c.set_text(text)).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn pasted() -> Pasted {
    let text = arboard::Clipboard::new().ok().and_then(|mut c| c.get_text().ok());
    Pasted { picture: text.is_none() && files::pasted().is_some(), text }
}

#[tauri::command]
pub async fn pasted_picture() -> Said<Response> {
    files::pasted().map(|p| Response::new(p.png())).ok_or_else(|| "no picture".into())
}

#[tauri::command]
pub fn print(window: WebviewWindow) -> Said<()> {
    #[cfg(all(feature = "drive", target_os = "macos"))]
    if let Some(folder) = std::env::var_os("PERECIX_CAPTURE_PRINT").map(PathBuf::from) {
        // First on A4, then on American paper.
        let a4 = folder.join("printed-a4.pdf");
        crate::drive::print_to(&window, if a4.exists() { folder.join("printed-letter.pdf") } else { a4 });
        return Ok(());
    }
    window.print().map_err(text)
}

fn drag_file(app: &AppHandle, id: &str) -> Said<PathBuf> {
    let item = app.state::<App>().library().get(id).map_err(text)?;
    Ok(files::drag_dir(app).join(format!("{}.png", item.name)))
}

/// Writes the picture that can be dragged into another program: when the dragging begins there is no time for it.
#[tauri::command]
pub async fn drag_prepare(app: AppHandle, request: Request<'_>) -> Said<()> {
    std::fs::create_dir_all(files::drag_dir(&app)).map_err(text)?;
    std::fs::write(drag_file(&app, &header(&request, "id"))?, sent(&request)?).map_err(text)
}

/// Drags the prepared file; the interface calls it while the button is down.
#[tauri::command]
pub async fn drag_out(app: AppHandle, window: WebviewWindow, id: String) -> Said<()> {
    let path = app.state::<App>().library().files(&id).map_err(text)?.into_iter().nth(1).map_or_else(|| drag_file(&app, &id), Ok)?;
    let icon = app.state::<App>().library().thumb(&id).ok().and_then(|t| Picture::from_png(&t)).map(|p| p.small(160).png()).unwrap_or_default();
    let (tx, rx) = tokio::sync::oneshot::channel();
    let w = window.clone();
    window
        .run_on_main_thread(move || {
            let label = w.label().to_string();
            let done = move |r: drag::DragResult, _: drag::CursorPosition| {
                let _ = app.emit_to(label.as_str(), "dragged", matches!(r, drag::DragResult::Dropped));
            };
            let r = drag::start_drag(&w, drag::DragItem::Files(vec![path]), drag::Image::Raw(icon), done, drag::Options::default());
            let _ = tx.send(r.map_err(text));
        })
        .map_err(text)?;
    rx.await.map_err(text)?
}

// ---- Update

fn update_text(app: &AppHandle, e: updater::Error) -> String {
    let st = app.state::<App>();
    match e {
        updater::Error::Check => st.tr("e_update_check"),
        updater::Error::Nothing => st.tr("e_update_none"),
        updater::Error::Install(why) => format!("{} ({why})", st.tr("e_update_install")),
    }
}

#[tauri::command]
pub async fn update_check(app: AppHandle) -> Said<Option<UpdateInfo>> {
    updater::check(&app).await.map_err(|e| update_text(&app, e))
}

#[tauri::command]
pub fn update_pending(app: AppHandle) -> Option<UpdateInfo> {
    updater::pending(&app)
}

#[tauri::command]
pub async fn update_install(app: AppHandle) -> Said<()> {
    updater::install(app.clone()).await.map_err(|e| update_text(&app, e))
}

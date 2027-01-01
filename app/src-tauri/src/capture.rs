//! Taking a picture: what is started by a hotkey, the menu or a button, until the picture is in the library.

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use capture_core::names::{self, Facts};
use capture_core::{Item, Meta};
use capture_screen::{Monitor, Picture, Rect, Trouble, Window};
use capture_video::Target;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

use crate::settings::Last;
use crate::state::{self, App};
use crate::{native, windows};

/// The largest side of the small picture in the library.
pub const THUMB: u32 = 480;

pub struct Shot {
    pub monitor: Monitor,
    pub picture: Arc<Picture>,
}

/// A selection going on.
struct Session {
    shots: Vec<Shot>,
    windows: Vec<Window>,
    front: (String, String),
    before: Option<native::Front>,
    main_hidden: bool,
}

#[derive(Default)]
pub struct Capture {
    session: Mutex<Option<Session>>,
    /// Every start gets a number; a newer one, or cancelling, ends the one before.
    turn: AtomicU32,
    begin: Mutex<Vec<Option<Begin>>>,
    /// When the countdown ends.
    ends: Mutex<Option<Instant>>,
}

/// The screen is frozen, something is being chosen on it.
pub fn selecting(app: &AppHandle) -> bool {
    app.state::<App>().capture.session.lock().is_some()
}

/// Shows a countdown; `left` tells when it is over.
pub fn count(app: &AppHandle, seconds: u32, show: impl FnOnce(&AppHandle)) {
    *app.state::<App>().capture.ends.lock() = Some(Instant::now() + Duration::from_secs(seconds.into()));
    show(app);
}

/// Milliseconds left of the countdown.
pub fn left(app: &AppHandle) -> u64 {
    app.state::<App>().capture.ends.lock().map_or(0, |t| t.saturating_duration_since(Instant::now()).as_millis() as u64)
}

/// What one screen's overlay has to know.
#[derive(Clone, Debug, Serialize)]
pub struct Begin {
    pub index: usize,
    /// any: a window by a click, the whole screen by a click beside them, an area by dragging; or only window | screen
    pub kind: String,
    /// With the bar of the other ways.
    pub bar: bool,
    /// The place of a video is chosen.
    pub video: bool,
    pub w: u32,
    pub h: u32,
    /// Pixels in a point.
    pub zoom: f64,
    /// How many screens there are: with more than one the whole screen has to be chosen.
    pub screens: usize,
    /// Windows from the front, in the pixels of this screen's picture.
    pub windows: Vec<Place>,
    /// The area captured last, if it was on this screen.
    pub last: Option<Rect>,
    /// There is one, on this screen or on another.
    pub again: bool,
    pub quick: bool,
    pub delay: u32,
    /// The pointer is on this screen.
    pub active: bool,
    /// Where it is, in the pixels of the picture.
    pub pointer: Option<(f64, f64)>,
}

#[derive(Clone, Debug, Serialize)]
pub struct Place {
    pub id: String,
    pub name: String,
    pub rect: Rect,
}

#[derive(Debug, Deserialize)]
pub struct Choice {
    pub index: usize,
    /// area | window | screen
    pub kind: String,
    /// In the pixels of the picture.
    pub rect: Option<Rect>,
    pub window: Option<String>,
    /// done | edit | copy | record
    pub action: String,
}

fn in_pixels(m: &Monitor, r: &Rect) -> Rect {
    Rect { x: (r.x - m.rect.x) * m.scale, y: (r.y - m.rect.y) * m.scale, w: r.w * m.scale, h: r.h * m.scale }
}

fn cursor(app: &AppHandle) -> (f64, f64) {
    let p = app.cursor_position().map(|p| (p.x, p.y)).unwrap_or_default();
    // Tauri gives the Mac's points multiplied by the main screen's magnification.
    let k = if cfg!(target_os = "macos") { capture_screen::monitors().iter().find(|m| m.main).map_or(1.0, |m| m.zoom) } else { 1.0 };
    (p.0 / k, p.1 / k)
}

pub fn run(app: &AppHandle, kind: &str, delay: u32) {
    start(app, kind, delay, false);
}

pub fn start(app: &AppHandle, kind: &str, delay: u32, hide_main: bool) {
    let (app, kind) = (app.clone(), kind.to_string());
    let turn = app.state::<App>().capture.turn.fetch_add(1, Ordering::SeqCst) + 1;
    std::thread::spawn(move || {
        if kind == "clipboard" {
            return from_clipboard(&app);
        }
        // While a video is made, its own key ends it, and pictures can be taken as usual.
        if kind == "video" && crate::video::next(&app) {
            return;
        }
        if let Err(t) = work(&app, &kind, delay, hide_main, turn) {
            stop(&app);
            trouble(&app, t);
        }
    });
}

fn trouble(app: &AppHandle, t: Trouble) {
    if t == Trouble::NoPermission {
        windows::open_main(app, "settings", None);
        return;
    }
    eprintln!("capture: {t:?}");
    say(app, "e_capture");
}

pub fn say(app: &AppHandle, key: &str) {
    app.dialog().message(app.state::<App>().tr(key)).title("Perecix Capture").kind(MessageDialogKind::Warning).show(|_| {});
}

fn work(app: &AppHandle, kind: &str, delay: u32, hide_main: bool, turn: u32) -> Result<(), Trouble> {
    let st = app.state::<App>();
    let current = || st.capture.turn.load(Ordering::SeqCst) == turn;
    // A hotkey pressed again while selecting starts over.
    let old = st.capture.session.lock().take();
    windows::hide_overlays(app);
    windows::close(app, "countdown");
    if !capture_screen::allowed() {
        capture_screen::ask();
        return Err(Trouble::NoPermission);
    }
    let before = old.as_ref().and_then(|s| s.before).or_else(native::front);
    let main_hidden = (hide_main && windows::hide_main(app)) || old.is_some_and(|s| s.main_hidden);
    if main_hidden {
        if let Some(f) = before {
            native::give_back(app, f);
        }
        std::thread::sleep(Duration::from_millis(250));
    }

    let monitors = capture_screen::monitors();
    let (cx, cy) = cursor(app);
    let active = monitors.iter().position(|m| m.rect.has(cx, cy)).or_else(|| monitors.iter().position(|m| m.main)).unwrap_or(0);
    let here = monitors.get(active).ok_or(Trouble::Failed("no screen"))?;
    if delay > 0 {
        let end = Instant::now() + Duration::from_secs(delay.into());
        *st.capture.ends.lock() = Some(end);
        windows::show_countdown(app, here);
        while Instant::now() < end {
            std::thread::sleep(Duration::from_millis(50));
            if !current() {
                return Ok(());
            }
        }
        windows::close(app, "countdown");
        std::thread::sleep(Duration::from_millis(120));
    }

    let (last, leave_notes) = {
        let s = st.settings.lock();
        (s.last.clone(), s.leave_notes)
    };
    // The notes are not part of the picture either, except when a window is to be chosen: that may be a note.
    let notes = if leave_notes && kind != "window" { capture_screen::notes() } else { vec![] };
    let main = app.get_webview_window("main").and_then(|w| native::id(&w));
    let (front, mut listed) = (capture_screen::in_front(), capture_screen::windows(main));
    listed.retain(|w| !notes.contains(&w.id));
    // Our own small windows are not part of the picture.
    let own = app.webview_windows().into_iter().filter(|(l, _)| l != "main").filter_map(|(_, w)| native::number(&w));
    let hide: Vec<u32> = own.chain(notes.iter().filter_map(|n| u32::try_from(*n).ok())).collect();
    let hidden = capture_screen::hide(notes);
    let wanted: Vec<Monitor> = match (kind, &last) {
        ("again", Some(l)) => monitors.iter().filter(|m| m.id == l.monitor).cloned().collect(),
        _ => monitors.clone(),
    };
    let shots = std::thread::scope(|s| {
        let jobs: Vec<_> = wanted.iter().map(|m| (m, s.spawn(|| capture_screen::monitor(m, &hide)))).collect();
        jobs.into_iter()
            .map(|(m, j)| Ok(Shot { monitor: m.clone(), picture: Arc::new(j.join().map_err(|_| Trouble::Failed("crashed"))??) }))
            .collect::<Result<Vec<Shot>, Trouble>>()
    });
    drop(hidden);
    let shots = shots?;
    if !current() {
        return Ok(());
    }
    let session = Session { shots, windows: listed, front, before, main_hidden };

    if kind == "again" {
        if let (Some(l), Some(shot)) = (&last, session.shots.first()) {
            let part = shot.picture.part(l.rect.x, l.rect.y, l.rect.w, l.rect.h).ok_or(Trouble::Failed("empty"))?;
            let meta = about(&session, &shot.monitor, &l.rect);
            let monitor = shot.monitor.clone();
            end(app, session, false);
            return finish(app, part, &monitor, meta, "done");
        }
    }
    if kind == "screen" && session.shots.len() == 1 {
        let (picture, monitor, front) = (session.shots[0].picture.clone(), session.shots[0].monitor.clone(), session.front.clone());
        end(app, session, false);
        return finish(app, Arc::unwrap_or_clone(picture), &monitor, front, "done");
    }

    let s = st.settings.lock().clone();
    // It may have moved since the start, during the delay.
    let (px, py) = cursor(app);
    let begins: Vec<Begin> = session
        .shots
        .iter()
        .enumerate()
        .map(|(i, shot)| {
            let m = &shot.monitor;
            Begin {
                index: i,
                kind: if ["window", "screen"].contains(&kind) { kind.to_string() } else { "any".into() },
                bar: kind == "bar" || kind == "video",
                video: kind == "video",
                w: shot.picture.w,
                h: shot.picture.h,
                zoom: m.zoom,
                screens: session.shots.len(),
                windows: session
                    .windows
                    .iter()
                    .filter(|w| w.rect.meet(&m.rect).is_some())
                    .map(|w| Place { id: w.id.to_string(), name: if w.title.is_empty() { w.app.clone() } else { format!("{} – {}", w.app, w.title) }, rect: in_pixels(m, &w.rect) })
                    .collect(),
                last: last.as_ref().filter(|l| l.monitor == m.id).map(|l| l.rect),
                again: last.is_some(),
                quick: s.quick,
                delay: s.delay,
                active: i == active,
                pointer: m.rect.has(px, py).then(|| ((px - m.rect.x) * m.scale, (py - m.rect.y) * m.scale)),
            }
        })
        .collect();
    windows::prepare_overlays(app, begins.len());
    *st.capture.session.lock() = Some(session);
    *st.capture.begin.lock() = begins.iter().cloned().map(Some).collect();
    for b in begins {
        if let Some(w) = windows::overlay(app, b.index) {
            let _ = w.emit_to(w.label(), "begin", b);
        }
    }
    Ok(())
}

/// The overlay's page asks this when it is loaded: it may be later than the event.
pub fn begun(app: &AppHandle, index: usize) -> Option<Begin> {
    app.state::<App>().capture.begin.lock().get(index).cloned().flatten()
}

pub fn frame(app: &AppHandle, index: usize) -> Option<Arc<Picture>> {
    app.state::<App>().capture.session.lock().as_ref()?.shots.get(index).map(|s| s.picture.clone())
}

/// The overlay has drawn the frozen picture: now it can be seen.
pub fn painted(app: &AppHandle, index: usize) {
    let st = app.state::<App>();
    let monitor = st.capture.session.lock().as_ref().and_then(|s| s.shots.get(index)).map(|s| s.monitor.clone());
    let active = begun(app, index).is_some_and(|b| b.active);
    if let (Some(m), Some(w)) = (monitor, windows::overlay(app, index)) {
        windows::show_overlay(&w, &m, active);
    }
}

/// Puts away the overlays, and gives the keyboard back.
fn end(app: &AppHandle, s: Session, cancelled: bool) {
    app.state::<App>().capture.begin.lock().clear();
    windows::hide_overlays(app);
    let _ = app.emit("end", ());
    if s.main_hidden && cancelled {
        windows::show_main(app);
    } else if let Some(f) = s.before {
        native::give_back(app, f);
    }
}

/// Esc, or anything that goes wrong.
pub fn stop(app: &AppHandle) {
    crate::video::back(app);
    let st = app.state::<App>();
    st.capture.turn.fetch_add(1, Ordering::SeqCst);
    windows::close(app, "countdown");
    let session = st.capture.session.lock().take();
    if let Some(s) = session {
        end(app, s, true);
    }
}

/// The app and the title a picture belongs to: the front window that has the middle of it.
fn about(s: &Session, m: &Monitor, r: &Rect) -> (String, String) {
    let (x, y) = (m.rect.x + (r.x + r.w / 2.0) / m.scale, m.rect.y + (r.y + r.h / 2.0) / m.scale);
    s.windows.iter().find(|w| w.rect.has(x, y)).map(|w| (w.app.clone(), w.title.clone())).unwrap_or_else(|| s.front.clone())
}

pub fn choose(app: &AppHandle, c: Choice) {
    let st = app.state::<App>();
    st.capture.turn.fetch_add(1, Ordering::SeqCst);
    let Some(s) = st.capture.session.lock().take() else { return };
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(t) = cut(&app, s, &c) {
            trouble(&app, t);
        }
    });
}

fn cut(app: &AppHandle, s: Session, c: &Choice) -> Result<(), Trouble> {
    let empty = Trouble::Failed("empty");
    if c.action == "record" {
        return record(app, s, c);
    }
    let (monitor, picture) = s.shots.get(c.index).map(|x| (x.monitor.clone(), x.picture.clone())).ok_or(empty)?;
    let (part, meta) = if let Some(w) = s.windows.iter().find(|w| c.kind == "window" && Some(w.id.to_string()) == c.window) {
        let r = in_pixels(&monitor, &w.rect);
        // Alone, with nothing over it; if the window can't be drawn so, then as it is on the screen.
        let p = capture_screen::window(w).ok().or_else(|| picture.part(r.x, r.y, r.w, r.h));
        (p, (w.app.clone(), w.title.clone()))
    } else if let (Some(r), "area") = (&c.rect, c.kind.as_str()) {
        let _ = state::change(app, |s| s.last = Some(Last { monitor: monitor.id, rect: *r }));
        (picture.part(r.x, r.y, r.w, r.h), about(&s, &monitor, r))
    } else {
        (Some((*picture).clone()), s.front.clone())
    };
    end(app, s, false);
    finish(app, part.ok_or(empty)?, &monitor, meta, &c.action)
}

/// The same choice, but for a video.
fn record(app: &AppHandle, s: Session, c: &Choice) -> Result<(), Trouble> {
    let m = s.shots.get(c.index).map(|x| x.monitor.clone()).ok_or(Trouble::Failed("empty"))?;
    let (target, about) = if let Some(w) = s.windows.iter().find(|w| c.kind == "window" && Some(w.id.to_string()) == c.window) {
        (Target::Window(m, w.clone()), (w.app.clone(), w.title.clone()))
    } else if let (Some(r), "area") = (&c.rect, c.kind.as_str()) {
        let _ = state::change(app, |s| s.last = Some(Last { monitor: m.id, rect: *r }));
        let place = Rect { x: m.rect.x + r.x / m.scale, y: m.rect.y + r.y / m.scale, w: r.w / m.scale, h: r.h / m.scale };
        let about = about(&s, &m, r);
        (Target::Area(m, place), about)
    } else {
        let all = m.rect;
        (Target::Area(m, all), s.front.clone())
    };
    let before = s.before;
    end(app, s, false);
    crate::video::setup(app, target, about, before);
    Ok(())
}

pub fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

/// A document with nothing on it yet; what is missing from it `readDoc` (`app/src/editor/doc.ts`) fills in.
fn blank(p: &Picture, zoom: f64) -> serde_json::Value {
    let solid = p.data.chunks_exact(4).all(|c| c[3] == 255);
    json!({
        "v": 1, "base": { "asset": "base", "w": p.w, "h": p.h }, "unit": zoom, "rect": [0, 0, p.w, p.h],
        "paper": if solid { "#ffffff" } else { "" }, "shapes": [],
    })
}

pub fn keep(app: &AppHandle, p: &Picture, zoom: f64, name: &str, meta: Meta) -> std::io::Result<Item> {
    let st = app.state::<App>();
    let item = st.library().create(name, &meta, &blank(p, zoom), ("base", p.png()), &p.small(THUMB).png())?;
    state::library_changed(app);
    Ok(item)
}

fn finish(app: &AppHandle, p: Picture, monitor: &Monitor, (program, title): (String, String), action: &str) -> Result<(), Trouble> {
    let st = app.state::<App>();
    let s = st.settings.lock().clone();
    let meta = Meta { at: now(), w: p.w, h: p.h, app: program, title, ..Meta::default() };
    let name = names::from_pattern(&s.pattern, &Facts { at: meta.at, app: &meta.app, title: &meta.title, number: s.number });
    let after = match action {
        "edit" => "editor",
        "copy" => "copy",
        _ => s.after.as_str(),
    };
    if after == "copy" || s.also_copy {
        crate::files::copy(&p).map_err(|_| Trouble::Failed("clipboard"))?;
    }
    let item = keep(app, &p, monitor.zoom, &name, meta).map_err(|e| {
        eprintln!("library: {e}");
        Trouble::Failed("the library can't be written")
    })?;
    let _ = state::change(app, |s| s.number += 1);
    match after {
        "editor" => windows::open_main(app, "editor", Some(item.id)),
        "preview" => windows::show_preview(app, monitor, &item.id),
        _ => {}
    }
    Ok(())
}

fn from_clipboard(app: &AppHandle) {
    let Some(p) = crate::files::pasted() else { return say(app, "e_clipboard") };
    let meta = Meta { at: now(), w: p.w, h: p.h, ..Meta::default() };
    let zoom = capture_screen::monitors().iter().find(|m| m.main).map_or(1.0, |m| m.zoom);
    let title = app.state::<App>().tr("clipboard_name");
    let name = names::from_pattern("{date} {time} {title}", &Facts { at: meta.at, app: "", title: &title, number: 0 });
    match keep(app, &p, zoom, &name, meta) {
        Ok(i) => windows::open_main(app, "editor", Some(i.id)),
        Err(_) => say(app, "e_file"),
    }
}

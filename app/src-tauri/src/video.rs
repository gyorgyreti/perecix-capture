//! Recording a video: from the choice on the overlay until the recording is in the library.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use capture_core::names::{self, Facts};
use capture_core::{Film, Item, Meta};
use capture_screen::{Monitor, Rect};
use capture_video::{Made, Microphone, Options, Recorder, Target, Trouble, FPS};
use parking_lot::Mutex;
use serde::Serialize;
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager};

use crate::capture::{self, say, THUMB};
use crate::state::{self, App};
use crate::{files, menus, native, windows};

/// Before it starts, if the user wants a countdown.
const COUNT: u32 = 3;

enum Stage {
    /// It can still be told what is recorded.
    Setup,
    Count,
    /// The system is getting ready, or the file is being finished.
    Busy,
    Live(Recorder),
}

struct Now {
    target: Target,
    monitor: Monitor,
    /// What is recorded, in the system's units.
    place: Rect,
    about: (String, String),
    before: Option<native::Front>,
    stage: Stage,
    file: PathBuf,
    at: i64,
    /// While this is kept, Perecix Notes hides its notes from the recording (on Windows; on a Mac they are left out here).
    _notes: Option<perecix_tabs::Held>,
}

#[derive(Default)]
pub struct Video {
    now: Mutex<Option<Now>>,
    /// Every step gets a number: a countdown that was stopped must not start anything.
    turn: AtomicU32,
}

/// What the bar and the frame have to know.
#[derive(Clone, Debug, Default, Serialize)]
pub struct View {
    /// setup | count | busy | live, or empty
    pub stage: &'static str,
    /// none | denied | ask | ready
    pub microphone: &'static str,
    /// One window is recorded, wherever it goes.
    pub window: bool,
    /// The place of it on its screen, in points of the interface.
    pub hole: Rect,
}

#[derive(Clone, Copy, Debug, Default, Serialize)]
pub struct Level {
    pub seconds: f64,
    /// 0 to 1
    pub level: f32,
    pub paused: bool,
}

pub fn view(app: &AppHandle) -> View {
    let st = app.state::<App>();
    let n = st.video.now.lock();
    let Some(n) = n.as_ref() else { return View::default() };
    let stage = match n.stage {
        Stage::Setup => "setup",
        Stage::Count => "count",
        Stage::Busy => "busy",
        Stage::Live(_) => "live",
    };
    let microphone = match capture_video::microphone() {
        Microphone::None => "none",
        Microphone::Denied => "denied",
        Microphone::Ask => "ask",
        Microphone::Ready => "ready",
    };
    let (m, u) = (&n.monitor.rect, windows::unit(&n.monitor));
    let hole = Rect { x: (n.place.x - m.x) / u, y: (n.place.y - m.y) / u, w: n.place.w / u, h: n.place.h / u };
    View { stage, microphone, window: matches!(n.target, Target::Window(..)), hole }
}

pub fn level(app: &AppHandle) -> Level {
    match app.state::<App>().video.now.lock().as_ref().map(|n| &n.stage) {
        Some(Stage::Live(r)) => {
            let s = r.status();
            Level { seconds: s.seconds, level: s.level, paused: s.paused }
        }
        _ => Level::default(),
    }
}

pub fn fit(app: &AppHandle, w: f64, h: f64) {
    let m = app.state::<App>().video.now.lock().as_ref().map(|n| n.monitor.clone());
    if let Some(m) = m {
        windows::fit_recording(app, &m, w, h);
    }
}

/// Something is being recorded, or is about to be.
pub fn on(app: &AppHandle) -> bool {
    app.state::<App>().video.now.lock().is_some()
}

fn changed(app: &AppHandle) {
    let _ = app.emit("video", view(app));
    menus::refresh(app);
}

/// The place is chosen: the bar comes, where the sounds can be chosen and the recording started.
pub fn setup(app: &AppHandle, target: Target, about: (String, String), before: Option<native::Front>) {
    let (monitor, place) = match &target {
        Target::Area(m, r) => (m.clone(), *r),
        Target::Window(m, w) => (m.clone(), w.rect),
    };
    put_away(app);
    let st = app.state::<App>();
    st.video.turn.fetch_add(1, Ordering::SeqCst);
    let n = Now { target, monitor: monitor.clone(), place, about, before, stage: Stage::Setup, file: PathBuf::new(), at: 0, _notes: None };
    *st.video.now.lock() = Some(n);
    windows::show_recording(app, &monitor, &place);
    changed(app);
}

fn put_away(app: &AppHandle) {
    windows::close(app, "countdown");
    windows::close(app, "rec-bar");
    windows::close(app, "rec-frame");
}

/// The hotkey, the menu and the tab: it goes on to the next step, whichever that is. `false`: nothing is being recorded.
pub fn next(app: &AppHandle) -> bool {
    enum Step {
        Begin,
        Back,
        Finish,
        Wait,
    }
    let step = match app.state::<App>().video.now.lock().as_ref().map(|n| &n.stage) {
        None => return false,
        Some(Stage::Setup) => Step::Begin,
        Some(Stage::Count) => Step::Back,
        Some(Stage::Live(_)) => Step::Finish,
        Some(Stage::Busy) => Step::Wait,
    };
    match step {
        Step::Begin => begin(app),
        Step::Back => back(app),
        Step::Finish => finish(app),
        Step::Wait => {}
    }
    true
}

/// Stops the countdown.
pub fn back(app: &AppHandle) {
    let st = app.state::<App>();
    {
        let mut now = st.video.now.lock();
        let Some(n) = now.as_mut().filter(|n| matches!(n.stage, Stage::Count)) else { return };
        n.stage = Stage::Setup;
        st.video.turn.fetch_add(1, Ordering::SeqCst);
    }
    windows::close(app, "countdown");
    changed(app);
}

/// Closes the bar without recording anything.
pub fn cancel(app: &AppHandle) {
    let st = app.state::<App>();
    {
        let mut now = st.video.now.lock();
        if now.as_ref().is_none_or(|n| matches!(n.stage, Stage::Live(_) | Stage::Busy)) {
            return;
        }
        st.video.turn.fetch_add(1, Ordering::SeqCst);
        *now = None;
    }
    put_away(app);
    changed(app);
}

pub fn begin(app: &AppHandle) {
    let st = app.state::<App>();
    let (turn, monitor, place) = {
        let mut now = st.video.now.lock();
        let Some(n) = now.as_mut().filter(|n| matches!(n.stage, Stage::Setup)) else { return };
        n.stage = Stage::Count;
        (st.video.turn.fetch_add(1, Ordering::SeqCst) + 1, n.monitor.clone(), n.place)
    };
    let app = app.clone();
    std::thread::spawn(move || {
        changed(&app);
        let st = app.state::<App>();
        let wanted = st.settings.lock().video.clone();
        if wanted.microphone {
            // The Mac's own question; without the permission it is recorded without the microphone.
            capture_video::ask_microphone();
        }
        if wanted.count {
            capture::count(&app, COUNT, |app| windows::show_countdown_in(app, &monitor, &place));
            while capture::left(&app) > 0 {
                std::thread::sleep(Duration::from_millis(30));
                if st.video.turn.load(Ordering::SeqCst) != turn {
                    return;
                }
            }
            windows::close(&app, "countdown");
        }
        if let Err(t) = start(&app, turn) {
            *st.video.now.lock() = None;
            put_away(&app);
            changed(&app);
            trouble(&app, &t);
        }
    });
}

/// Recordings are made here, and get into the library when they are finished: a folder that is copied to other computers
/// would copy every half of them.
fn folder(app: &AppHandle) -> PathBuf {
    app.state::<App>().data_dir.join("recording")
}

fn start(app: &AppHandle, turn: u32) -> Result<(), Trouble> {
    let st = app.state::<App>();
    let s = st.settings.lock().clone();
    let (target, window, before) = {
        let mut now = st.video.now.lock();
        let Some(n) = now.as_mut().filter(|n| matches!(n.stage, Stage::Count) && st.video.turn.load(Ordering::SeqCst) == turn) else { return Ok(()) };
        n.stage = Stage::Busy;
        n.at = capture::now();
        n.file = folder(app).join(format!("{}.mp4", n.at));
        if s.leave_notes {
            n._notes = perecix_tabs::window::shared(app, |s| s.hold("notes-out")).flatten();
        }
        (n.target.clone(), matches!(n.target, Target::Window(..)), n.before)
    };
    if let Some(f) = before {
        // The bar was clicked: the program that is shown gets the keyboard back.
        native::give_back(app, f);
    }
    if window {
        // The frame can't go with the window.
        windows::close(app, "rec-frame");
    }
    changed(app);
    let dir = folder(app);
    std::fs::create_dir_all(&dir)?;
    let own = app.get_webview_window("main").and_then(|w| native::number(&w));
    let options = Options { microphone: s.video.microphone, sound: s.video.sound, clicks: s.video.clicks, leave_notes: s.leave_notes, own };
    let file = st.video.now.lock().as_ref().map(|n| n.file.clone()).unwrap_or_default();
    let r = Recorder::start(target, options, &file)?;
    if let Some(n) = st.video.now.lock().as_mut() {
        n.stage = Stage::Live(r);
    }
    changed(app);
    // It may end by itself: the window was closed, or the disk is full.
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(200));
        let st = app.state::<App>();
        if st.video.turn.load(Ordering::SeqCst) != turn {
            return;
        }
        let ended = match st.video.now.lock().as_mut() {
            Some(Now { stage: Stage::Live(r), before, .. }) => {
                *before = native::front_of_others().or(*before);
                r.status().ended
            }
            _ => return,
        };
        if ended {
            return finish(&app);
        }
    });
    Ok(())
}

pub fn pause(app: &AppHandle, on: bool) {
    let mut before = None;
    if let Some(Now { stage: Stage::Live(r), before: b, .. }) = app.state::<App>().video.now.lock().as_ref() {
        r.pause(on);
        before = *b;
    }
    if let Some(f) = before.filter(|_| !on) {
        native::give_back(app, f);
    }
}

/// Takes the recorder out of the state; the rest stays until the file is finished.
fn take(app: &AppHandle) -> Option<Recorder> {
    let st = app.state::<App>();
    let mut now = st.video.now.lock();
    let n = now.as_mut()?;
    if !matches!(n.stage, Stage::Live(_)) {
        return None;
    }
    st.video.turn.fetch_add(1, Ordering::SeqCst);
    match std::mem::replace(&mut n.stage, Stage::Busy) {
        Stage::Live(r) => Some(r),
        _ => None,
    }
}

pub fn discard(app: &AppHandle) {
    let Some(r) = take(app) else { return };
    put_away(app);
    let app = app.clone();
    std::thread::spawn(move || {
        r.discard();
        sweep(&app);
        *app.state::<App>().video.now.lock() = None;
        changed(&app);
    });
}

pub fn finish(app: &AppHandle) {
    let Some(r) = take(app) else { return };
    put_away(app);
    let app = app.clone();
    std::thread::spawn(move || {
        changed(&app);
        let made = r.finish();
        let Some(n) = app.state::<App>().video.now.lock().take() else { return };
        changed(&app);
        let why = made.as_ref().map_or_else(|t| Some(t.clone()), |m| m.trouble.clone());
        let kept = made.and_then(|m| keep(&app, &m, &n.file, n.at, n.about, n.monitor.zoom));
        match kept {
            Ok(item) => after(&app, &item, &n.monitor),
            Err(t) => return trouble(&app, &t),
        }
        sweep(&app);
        // If the window was closed, that was the end the user wanted.
        if let Some(t) = why.filter(|t| *t != Trouble::Gone) {
            trouble(&app, &t);
        }
    });
}

fn keep(app: &AppHandle, made: &Made, file: &Path, at: i64, (program, title): (String, String), zoom: f64) -> Result<Item, Trouble> {
    let st = app.state::<App>();
    let s = st.settings.lock().clone();
    let i = &made.info;
    // The very first picture often has the last moment of something else.
    let thumb = capture_video::picture(file, (i.pictures / 3).min(u64::from(FPS)))?.small(THUMB).png();
    let size = std::fs::metadata(file)?.len();
    let film = Film { pictures: i.pictures, sound: i.sound, size };
    let meta = Meta { at, w: i.w, h: i.h, app: program, title, url: String::new(), film: Some(film) };
    let name = names::from_pattern(&s.pattern, &Facts { at, app: &meta.app, title: &meta.title, number: s.number });
    let doc = json!({ "v": 1, "zoom": zoom, "cuts": [], "splits": [] });
    let item = st.library().create_film(&name, &meta, &doc, made.peaks.clone(), &thumb, file)?;
    state::library_changed(app);
    let _ = state::change(app, |s| s.number += 1);
    Ok(item)
}

fn after(app: &AppHandle, item: &Item, monitor: &Monitor) {
    let st = app.state::<App>();
    let (after, also) = {
        let s = st.settings.lock();
        (s.after.clone(), s.also_copy)
    };
    if after == "copy" || also {
        if let Ok(f) = st.library().film(&item.id) {
            let _ = files::copy_file(&f);
        }
    }
    match after.as_str() {
        "editor" => windows::open_main(app, "editor", Some(item.id.clone())),
        "preview" => windows::show_preview(app, monitor, &item.id),
        _ => {}
    }
}

fn trouble(app: &AppHandle, t: &Trouble) {
    eprintln!("video: {t}");
    let text = match t {
        Trouble::NoPermission => return windows::open_main(app, "settings", None),
        Trouble::NoSpace => "e_video_space",
        Trouble::NoEncoder => "e_video_encoder",
        Trouble::Gone => "e_video_gone",
        _ => "e_video",
    };
    say(app, text);
}

/// The Mac's encoder leaves files of its own beside the recording.
fn sweep(app: &AppHandle) {
    for f in std::fs::read_dir(folder(app)).into_iter().flatten().flatten().map(|e| e.path()) {
        if f.extension().is_none_or(|e| e != "mp4") {
            let _ = std::fs::remove_file(f);
        }
    }
}

/// The app or the computer stopped in the middle of a recording: what can be read of it gets into the library.
pub fn recover(app: &AppHandle) {
    let _ = std::fs::remove_dir_all(app.state::<App>().data_dir.join("saving"));
    sweep(app);
    for f in std::fs::read_dir(folder(app)).into_iter().flatten().flatten().map(|e| e.path()) {
        let at = f.file_stem().and_then(|s| s.to_str()?.parse().ok()).unwrap_or_else(capture::now);
        let found = capture_video::info(&f).ok().filter(|i| i.pictures > 0).map(|info| Made { info, peaks: Vec::new(), trouble: None });
        if found.and_then(|m| keep(app, &m, &f, at, Default::default(), 1.0).ok()).is_none() {
            let _ = std::fs::remove_file(&f);
        }
    }
}

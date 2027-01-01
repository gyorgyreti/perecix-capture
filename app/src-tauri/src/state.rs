//! The app's shared state.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use capture_core::Library;
use parking_lot::Mutex;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::capture::Capture;
use crate::film::Films;
use crate::i18n::{t, Lang};
use crate::settings::Settings;
use crate::video::Video;

pub struct App {
    pub data_dir: PathBuf,
    pub settings: Mutex<Settings>,
    library: Mutex<Arc<Library>>,
    pub capture: Capture,
    pub video: Video,
    pub films: Films,
    /// Which hotkey can't be reserved, because another program uses it.
    pub taken: Mutex<Vec<String>>,
    /// What the main window opens when it is ready.
    pub start: Mutex<View>,
    /// The program that had the keyboard before the tab's panel was opened.
    pub before_tab: Mutex<Option<crate::native::Front>>,
    /// The picture in the small preview.
    pub preview: Mutex<Option<String>>,
    /// Parts of a document that arrived before the document itself.
    pub parts: Mutex<HashMap<(String, String), Vec<u8>>>,
    /// Where a picture was saved last: saving it again writes the same file.
    pub saved: Mutex<HashMap<(String, String), PathBuf>>,
}

/// A page of the main window: `library`, `settings`, or `editor` with a picture.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct View {
    pub name: &'static str,
    pub id: Option<String>,
}

#[derive(Clone, Serialize)]
pub struct Info {
    pub version: String,
    pub platform: &'static str,
    pub lang: &'static str,
    pub taken: Vec<String>,
    /// Windows may open its own Snipping Tool with Print Screen.
    pub snipping: bool,
    /// Starts an area too.
    pub spare: Option<&'static str>,
    pub folder: String,
    pub settings: Settings,
    pub allowed: bool,
    /// Perecix Notes is on this computer.
    pub notes: bool,
    /// Where the finished videos are saved.
    pub films: String,
}

pub fn folder(app: &AppHandle, s: &Settings) -> PathBuf {
    if !s.folder.is_empty() {
        return PathBuf::from(&s.folder);
    }
    app.path().picture_dir().or_else(|_| app.path().home_dir()).unwrap_or_default().join("Perecix Capture")
}

pub fn film_folder(app: &AppHandle, s: &Settings) -> PathBuf {
    if !s.film.folder.is_empty() {
        return PathBuf::from(&s.film.folder);
    }
    if std::env::var_os("PERECIX_CAPTURE_DATA").is_some() {
        // A test leaves nothing in the user's own folder.
        return folder(app, s).join("Videos");
    }
    app.path().video_dir().or_else(|_| app.path().home_dir()).unwrap_or_default().join("Perecix Capture")
}

impl App {
    pub fn new(app: &AppHandle, data_dir: PathBuf, settings: Settings) -> Self {
        Self {
            library: Mutex::new(Arc::new(Library::new(&folder(app, &settings)))),
            data_dir,
            settings: Mutex::new(settings),
            capture: Capture::default(),
            video: Video::default(),
            films: Films::default(),
            taken: Mutex::default(),
            start: Mutex::new(View { name: "library", id: None }),
            before_tab: Mutex::default(),
            preview: Mutex::default(),
            parts: Mutex::default(),
            saved: Mutex::default(),
        }
    }
    pub fn library(&self) -> Arc<Library> {
        self.library.lock().clone()
    }
    pub fn lang(&self) -> Lang {
        Lang::resolve(&self.settings.lock().language)
    }
    pub fn tr(&self, key: &str) -> String {
        t(self.lang(), key).to_string()
    }
}

/// Changes the settings, saves them, and tells everybody.
pub fn change(app: &AppHandle, f: impl FnOnce(&mut Settings)) -> Result<(), String> {
    let st = app.state::<App>();
    let (before, now) = {
        let mut s = st.settings.lock();
        let before = s.clone();
        f(&mut s);
        (before, s.clone())
    };
    if before == now {
        return Ok(());
    }
    now.save(&st.data_dir.join("settings.json")).map_err(|e| e.to_string())?;
    if before.folder != now.folder {
        *st.library.lock() = Arc::new(Library::new(&folder(app, &now)));
        library_changed(app);
    }
    if before.hotkeys != now.hotkeys {
        crate::hotkeys::register(app);
    }
    if before.hotkeys != now.hotkeys || before.language != now.language || before.delay != now.delay || before.tab.visible != now.tab.visible {
        crate::menus::refresh(app);
    }
    if before.tab != now.tab || before.language != now.language {
        perecix_tabs::window::apply(app);
    }
    let _ = app.emit("info", info(app));
    Ok(())
}

pub fn info(app: &AppHandle) -> Info {
    let st = app.state::<App>();
    let settings = st.settings.lock().clone();
    let taken = st.taken.lock().clone();
    let films = film_folder(app, &settings).to_string_lossy().into_owned();
    Info {
        version: app.package_info().version.to_string(),
        platform: std::env::consts::OS,
        lang: st.lang().code(),
        taken,
        snipping: crate::hotkeys::snipping(&settings),
        spare: settings.spare(),
        folder: folder(app, &settings).to_string_lossy().into_owned(),
        settings,
        allowed: capture_screen::allowed(),
        notes: capture_screen::notes_installed(),
        films,
    }
}

pub fn library_changed(app: &AppHandle) {
    let _ = app.emit("library", ());
}

//! The tab at the edge of the screen, with a panel to start a capture from. The windows are made by `perecix-tabs`, the
//! same way in every Perecix app.

use std::time::Duration;

use perecix_tabs::window::{self, Host, Look, Part, Spot};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow};

use crate::state::{self, App};
use crate::{capture, native};

struct Tab;

impl Host for Tab {
    fn spot(&self, app: &AppHandle) -> Spot {
        app.state::<App>().settings.lock().tab.clone()
    }
    fn keep(&self, app: &AppHandle, spot: Spot) {
        let _ = state::change(app, |s| s.tab = spot);
    }
    fn page(&self, _: Part) -> WebviewUrl {
        WebviewUrl::App("index.html".into())
    }
    fn title(&self, app: &AppHandle, part: Part) -> String {
        if part == Part::Tab { app.state::<App>().tr("tab_name") } else { "Perecix Capture".into() }
    }
    fn width(&self) -> f64 {
        310.0
    }
    fn made(&self, w: &WebviewWindow) {
        // Not in the pictures. (On a Mac they are left out by their number.)
        let _ = w.set_content_protected(true);
    }
    fn busy(&self, app: &AppHandle) -> bool {
        capture::selecting(app)
    }
    fn opening(&self, app: &AppHandle) {
        *app.state::<App>().before_tab.lock() = native::front();
    }
}

pub fn start(app: &AppHandle) -> tauri::Result<()> {
    // A copy being tested keeps to itself.
    let own = std::env::var_os("PERECIX_CAPTURE_DATA").map(|_| app.state::<App>().data_dir.join("tabs"));
    let Some(dir) = own.or_else(perecix_tabs::folder) else { return Ok(()) };
    window::start(app, dir, "capture", 2, Tab)
}

#[tauri::command]
pub fn tab_look(app: AppHandle) -> Look {
    window::look(&app)
}
#[tauri::command]
pub fn tab_drag_start(app: AppHandle) {
    window::drag_start(&app);
}
#[tauri::command]
pub fn tab_drag_end(app: AppHandle) {
    window::drag_end(&app);
}
#[tauri::command]
pub fn tab_toggle(app: AppHandle) {
    window::toggle(&app);
}
#[tauri::command]
pub fn tab_close(app: AppHandle) {
    window::hide_panel(&app);
}
#[tauri::command]
pub fn tab_height(app: AppHandle, h: f64) {
    window::panel_height(&app, h);
}

/// Starts a capture from the panel. The click has brought this app forward: the one before it is given back its place
/// first, so that it looks as it did, and the picture gets its name.
#[tauri::command]
pub fn tab_capture(app: AppHandle, kind: String) {
    window::hide_panel(&app);
    let before = app.state::<App>().before_tab.lock().take();
    std::thread::spawn(move || {
        if let Some(f) = before {
            native::give_back(&app, f);
        }
        std::thread::sleep(Duration::from_millis(150));
        capture::run(&app, &kind, 0);
    });
}

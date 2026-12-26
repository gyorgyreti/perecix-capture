//! The app's windows: the main one (library, editor, settings), one overlay on every screen for selecting, the
//! countdown and the small preview.

use capture_screen::{Monitor, Rect};
use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::native;
use crate::state::{App, View};

pub const OVERLAY: &str = "overlay-";
/// The card with the room its shadow needs.
const PREVIEW: (f64, f64) = (360.0, 384.0);
const COUNTDOWN: f64 = 170.0;
/// The bar of a recording, with the room its shadow needs.
const RECORDING: (f64, f64) = (900.0, 88.0);

fn builder<'a>(app: &'a AppHandle, label: &str) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into())).title("Perecix Capture")
}

/// Puts a window to a place given in the system's units: points on a Mac, pixels on Windows.
fn place(w: &WebviewWindow, r: &Rect) {
    if cfg!(target_os = "macos") {
        let _ = w.set_size(LogicalSize::new(r.w, r.h));
        let _ = w.set_position(LogicalPosition::new(r.x, r.y));
    } else {
        let at = PhysicalPosition::new(r.x as i32, r.y as i32);
        let _ = w.set_position(at);
        let _ = w.set_size(PhysicalSize::new(r.w as u32, r.h as u32));
        // Arriving on a screen of another magnification may have resized and moved it.
        let _ = w.set_position(at);
    }
}

/// Points of the interface in the system's units on that screen.
pub fn unit(m: &Monitor) -> f64 {
    if cfg!(target_os = "macos") {
        1.0
    } else {
        m.zoom
    }
}

// ---- The main window

pub fn open_main(app: &AppHandle, name: &'static str, id: Option<String>) {
    let app = app.clone();
    // Not on the caller's thread: on Windows a window made in an event handler never gets ready.
    std::thread::spawn(move || {
        let view = View { name, id };
        native::restart_policy(&app, true);
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.emit("view", &view);
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
            return;
        }
        *app.state::<App>().start.lock() = view;
        let made = builder(&app, "main").inner_size(1240.0, 800.0).min_inner_size(860.0, 560.0).disable_drag_drop_handler().center().visible(false).build();
        if let Ok(w) = made {
            let a = app.clone();
            w.on_window_event(move |ev| {
                if let tauri::WindowEvent::Destroyed = ev {
                    native::restart_policy(&a, false);
                }
            });
        }
    });
}

/// The main window hides while a picture is taken from its own button.
pub fn hide_main(app: &AppHandle) -> bool {
    match app.get_webview_window("main") {
        Some(w) if w.is_visible().unwrap_or(false) => w.hide().is_ok(),
        _ => false,
    }
}

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.set_focus();
    }
}

// ---- Selecting

/// One hidden window for every screen, made in advance, so that selecting starts at once.
pub fn prepare_overlays(app: &AppHandle, count: usize) {
    for i in 0..count {
        let label = format!("{OVERLAY}{i}");
        if app.get_webview_window(&label).is_some() {
            continue;
        }
        let made = builder(app, &label)
            .decorations(false)
            .shadow(false)
            .transparent(true)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .skip_taskbar(true)
            .always_on_top(true)
            .accept_first_mouse(true)
            .content_protected(true)
            // Hidden, it gets ready with the frozen picture; it must not be slowed down for being hidden.
            .background_throttling(BackgroundThrottlingPolicy::Disabled)
            .visible(false)
            .build();
        if let Ok(w) = made {
            native::above_all(&w);
        }
    }
}

pub fn overlay(app: &AppHandle, i: usize) -> Option<WebviewWindow> {
    app.get_webview_window(&format!("{OVERLAY}{i}"))
}

pub fn show_overlay(w: &WebviewWindow, m: &Monitor, focus: bool) {
    place(w, &m.rect);
    let _ = w.show();
    if focus {
        let _ = w.set_focus();
    }
}

pub fn hide_overlays(app: &AppHandle) {
    for (label, w) in app.webview_windows() {
        if label.starts_with(OVERLAY) {
            let _ = w.hide();
        }
    }
}

// ---- Countdown and preview

fn small(app: &AppHandle, label: &str, r: &Rect) -> Option<WebviewWindow> {
    let w = builder(app, label)
        .decorations(false)
        .shadow(false)
        .transparent(true)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .focused(false)
        .accept_first_mouse(true)
        .content_protected(true)
        .visible(false)
        .build()
        .ok()?;
    native::above_all(&w);
    place(&w, r);
    Some(w)
}

pub fn show_countdown(app: &AppHandle, m: &Monitor) {
    show_countdown_in(app, m, &m.rect);
}

/// In the middle of a part of the screen.
pub fn show_countdown_in(app: &AppHandle, m: &Monitor, r: &Rect) {
    close(app, "countdown");
    let s = COUNTDOWN * unit(m);
    small(app, "countdown", &Rect { x: r.x + (r.w - s) / 2.0, y: r.y + (r.h - s) / 2.0, w: s, h: s });
}

/// The part of the screen without the Dock or the taskbar.
fn work_area(app: &AppHandle, m: &Monitor) -> Rect {
    app.available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|t| {
            let (a, k) = (t.work_area(), if cfg!(target_os = "macos") { t.scale_factor() } else { 1.0 });
            Rect { x: f64::from(a.position.x) / k, y: f64::from(a.position.y) / k, w: f64::from(a.size.width) / k, h: f64::from(a.size.height) / k }
        })
        .find(|a| m.rect.has(a.x + a.w / 2.0, a.y + a.h / 2.0))
        .unwrap_or(m.rect)
}

/// The frame around what is recorded, and the bar with the buttons. Neither is in the recording.
pub fn show_recording(app: &AppHandle, m: &Monitor, place: &Rect) {
    if let Some(w) = small(app, "rec-frame", &m.rect) {
        // Everything under it works as if it were not there.
        let _ = w.set_ignore_cursor_events(true);
        // The bar comes after it, so that it is above it.
        for _ in 0..60 {
            if w.is_visible().unwrap_or(true) {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(25));
        }
    }
    let (u, work) = (unit(m), work_area(app, m));
    let (w, h) = (RECORDING.0 * u, RECORDING.1 * u);
    let x = (place.x + (place.w - w) / 2.0).min(work.x + work.w - w).max(work.x);
    // Under it if there is room, otherwise over its lower edge.
    let under = place.y + place.h;
    let y = if under + h <= work.y + work.h { under } else { (under - h).min(work.y + work.h - h) }.max(work.y);
    small(app, "rec-bar", &Rect { x, y, w, h });
}

/// The bar is as large as its page needs, so that it covers nothing else. The middle of its lower edge stays, also if the
/// user has moved it.
pub fn fit_recording(app: &AppHandle, m: &Monitor, w: f64, h: f64) {
    let Some(bar) = app.get_webview_window("rec-bar") else { return };
    let (Ok(p), Ok(s)) = (bar.outer_position(), bar.outer_size()) else { return };
    let k = if cfg!(target_os = "macos") { bar.scale_factor().unwrap_or(1.0) } else { 1.0 };
    let (u, work) = (unit(m), work_area(app, m));
    let (w, h) = (w * u, h * u);
    let (middle, low) = ((f64::from(p.x) + f64::from(s.width) / 2.0) / k, f64::from(p.y + s.height as i32) / k);
    let x = (middle - w / 2.0).min(work.x + work.w - w).max(work.x);
    place(&bar, &Rect { x, y: (low - h).max(work.y), w, h });
}

pub fn show_preview(app: &AppHandle, m: &Monitor, id: &str) {
    *app.state::<App>().preview.lock() = Some(id.to_string());
    if let Some(w) = app.get_webview_window("preview") {
        let _ = w.emit("preview", id);
        return;
    }
    let u = unit(m);
    let (w, h, work) = (PREVIEW.0 * u, PREVIEW.1 * u, work_area(app, m));
    small(app, "preview", &Rect { x: work.x + work.w - w, y: work.y + work.h - h, w, h });
}

pub fn close(app: &AppHandle, label: &str) {
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.destroy();
    }
}

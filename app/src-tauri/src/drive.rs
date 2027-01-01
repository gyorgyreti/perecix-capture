//! For tests only (feature `drive`): commands on the standard input, one JSON in each line, answers on the output.
//! `{"window": "main", "js": "..."}`, `{"windows": true}`, `{"window": "main", "shot": "/path.tiff"}`, `{"start": "area"}`,
//! `{"pointer": [x, y, button is down]}` for the tab at the edge.
//! `{"move": "rec-bar", "to": [x, y]}`, `{"do": "restore" | "minimize" | "close"}` with the main window.
//! For videos: `{"microphone": false}` as if there were none, `{"press": [x, y]}` (and `[]`) the mouse on the sample screen.
//! The rest of it goes with the buttons of the windows `rec-bar`, `preview` and `main`.

use std::io::BufRead;

use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

pub fn start(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines().map_while(Result::ok) {
            let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
            println!("DRIVE {}", one(&app, &v));
        }
        app.exit(0);
    });
}

fn one(app: &AppHandle, v: &Value) -> Value {
    if v["windows"] == true {
        return app
            .webview_windows()
            .iter()
            .map(|(l, w)| {
                let (p, s) = (w.outer_position().unwrap_or_default(), w.outer_size().unwrap_or_default());
                (l.clone(), json!({
                    "visible": w.is_visible().unwrap_or(false), "focused": w.is_focused().unwrap_or(false), "maximized": w.is_maximized().unwrap_or(false),
                    "at": [p.x, p.y, s.width, s.height], "scale": w.scale_factor().ok()
                }))
            })
            .collect::<serde_json::Map<_, _>>()
            .into();
    }
    if let Some(p) = v["pointer"].as_array() {
        let at = |i: usize| p.get(i).and_then(Value::as_f64).unwrap_or(0.0);
        *perecix_tabs::window::POINTER.lock().unwrap() = Some((at(0), at(1), p.get(2) == Some(&Value::Bool(true))));
        return Value::Null;
    }
    if let Some(on) = v["microphone"].as_bool() {
        capture_video::NO_MICROPHONE.store(!on, std::sync::atomic::Ordering::Relaxed);
        return Value::Null;
    }
    if let Some(p) = v["press"].as_array() {
        *capture_video::PRESSED.lock() = p.first().and_then(Value::as_f64).zip(p.get(1).and_then(Value::as_f64));
        return Value::Null;
    }
    if let (Some(w), Some(x), Some(y)) = (v["move"].as_str().and_then(|l| app.get_webview_window(l)), v["to"][0].as_f64(), v["to"][1].as_f64()) {
        // In points on a Mac, in pixels on Windows, as everything here.
        let to: tauri::Position = if cfg!(target_os = "macos") { tauri::LogicalPosition::new(x, y).into() } else { tauri::PhysicalPosition::new(x, y).into() };
        return json!(w.set_position(to).is_ok());
    }
    if let (Some(what), Some(w)) = (v["do"].as_str(), app.get_webview_window("main")) {
        return json!(match what {
            "restore" => w.unmaximize(),
            "minimize" => w.minimize(),
            _ => w.close(),
        }
        .is_ok());
    }
    if let Some(kind) = v["start"].as_str() {
        crate::capture::run(app, kind, v["delay"].as_u64().unwrap_or(0) as u32);
        return Value::Null;
    }
    let Some(w) = v["window"].as_str().and_then(|l| app.get_webview_window(l)) else { return json!({ "error": "no window" }) };
    let (tx, rx) = std::sync::mpsc::channel::<Value>();
    if let Some(js) = v["js"].as_str() {
        let _ = w.eval_with_callback(js, move |r| {
            let _ = tx.send(serde_json::from_str(&r).unwrap_or(Value::Null));
        });
    } else if let Some(_path) = v["shot"].as_str() {
        #[cfg(target_os = "macos")]
        shot(&w, _path.to_string(), tx);
    }
    rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap_or(json!({ "error": "no answer" }))
}

/// What the web view draws, also without the permission to see the screen.
#[cfg(target_os = "macos")]
fn shot(w: &tauri::WebviewWindow, path: String, tx: std::sync::mpsc::Sender<Value>) {
    use objc2_app_kit::NSImage;
    use objc2_foundation::NSError;
    let _ = w.with_webview(move |v| {
        let v = unsafe { &*v.inner().cast::<objc2_web_kit::WKWebView>() };
        let done = block2::RcBlock::new(move |i: *mut NSImage, _: *mut NSError| {
            let data = unsafe { i.as_ref() }.and_then(|i| i.TIFFRepresentation());
            let ok = data.is_some_and(|d| std::fs::write(&path, d.to_vec()).is_ok());
            let _ = tx.send(json!(ok));
        });
        unsafe { v.takeSnapshotWithConfiguration_completionHandler(None, &done) };
    });
}

/// The same as `WebviewWindow::print`, but into a PDF file, without asking anything. "letter" in the file's name: on that
/// paper, otherwise on A4.
#[cfg(target_os = "macos")]
pub fn print_to(w: &tauri::WebviewWindow, file: std::path::PathBuf) {
    use objc2::runtime::AnyObject;
    use objc2::{class, msg_send};
    use objc2_foundation::NSString;
    let _ = w.with_webview(move |v| unsafe {
        let v = &*v.inner().cast::<objc2_web_kit::WKWebView>();
        let info: *mut AnyObject = msg_send![class!(NSPrintInfo), sharedPrintInfo];
        for side in [objc2::sel!(setTopMargin:), objc2::sel!(setRightMargin:), objc2::sel!(setBottomMargin:), objc2::sel!(setLeftMargin:)] {
            let set: unsafe extern "C-unwind" fn(*mut AnyObject, objc2::runtime::Sel, f64) = std::mem::transmute(objc2::ffi::objc_msgSend as unsafe extern "C-unwind" fn());
            set(info, side, 0.0);
        }
        let paper = if file.to_string_lossy().contains("letter") { "na-letter" } else { "iso-a4" };
        let _: () = msg_send![info, setPaperName: &*NSString::from_str(paper)];
        let (save, key, path) = (NSString::from_str("NSPrintSaveJob"), NSString::from_str("NSJobSavingURL"), NSString::from_str(&file.to_string_lossy()));
        let url: *mut AnyObject = msg_send![class!(NSURL), fileURLWithPath: &*path];
        let _: () = msg_send![info, setJobDisposition: &*save];
        let all: *mut AnyObject = msg_send![info, dictionary];
        let _: () = msg_send![all, setObject: url, forKey: &*key];
        let op: *mut AnyObject = msg_send![v, printOperationWithPrintInfo: info];
        let _: () = msg_send![op, setShowsPrintPanel: false];
        let _: () = msg_send![op, setShowsProgressPanel: false];
        let _: () = msg_send![op, setCanSpawnSeparateThread: true];
        let window: *mut AnyObject = msg_send![v, window];
        let none: *mut AnyObject = std::ptr::null_mut();
        let _: () = msg_send![op, runOperationModalForWindow: window, delegate: none, didRunSelector: None::<objc2::runtime::Sel>, contextInfo: std::ptr::null_mut::<std::ffi::c_void>()];
    });
}

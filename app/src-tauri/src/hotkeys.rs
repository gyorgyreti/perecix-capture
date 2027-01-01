//! Global hotkeys.

use std::str::FromStr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::native;
use crate::settings::{Settings, ACTIONS, PRINT_SCREEN};
use crate::state::{self, App};

static PAUSED: AtomicBool = AtomicBool::new(false);

pub fn parse(combo: &str) -> Option<Shortcut> {
    let parts: Vec<&str> = combo.split('+').map(|p| if p == "win" || p == "cmd" { "super" } else { p }).collect();
    // Alone, a letter could not be typed any more anywhere; only the F keys and PrintScreen may stand alone.
    let last = parts.last()?.to_ascii_lowercase();
    let alone = parts.len() == 1 && !(last == "printscreen" || (last.starts_with('f') && last.len() > 1));
    if alone || parts == ["shift", last.as_str()] && last.len() == 1 {
        return None;
    }
    Shortcut::from_str(&parts.join("+")).ok()
}

fn reserve(app: &AppHandle, action: &'static str, combo: &str) -> bool {
    parse(combo).is_some_and(|sc| {
        app.global_shortcut()
            .on_shortcut(sc, move |app, _, ev| {
                if ev.state == ShortcutState::Pressed {
                    crate::capture::run(app, action, 0);
                }
            })
            .is_ok()
    })
}

/// Reserves the combinations set; the ones that belong to another program go into the `taken` list.
pub fn register(app: &AppHandle) {
    let st = app.state::<App>();
    let s = st.settings.lock().clone();
    let _ = app.global_shortcut().unregister_all();
    let taken = ACTIONS.iter().filter(|(action, _)| !s.hotkey(action).is_empty() && !reserve(app, action, s.hotkey(action))).map(|(action, _)| action.to_string()).collect();
    if let Some(spare) = s.spare() {
        reserve(app, "area", spare);
    }
    *st.taken.lock() = taken;
}

/// While a new combination is being pressed in the settings, the old ones must not start anything.
pub fn pause(app: &AppHandle, on: bool) {
    PAUSED.store(on, Ordering::SeqCst);
    if on {
        let _ = app.global_shortcut().unregister_all();
    } else {
        register(app);
    }
}

/// A combination another program held is taken over as soon as that program lets it go: it has quit, or got another key.
pub fn watch(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(5));
        if app.state::<App>().taken.lock().is_empty() {
            continue;
        }
        let a = app.clone();
        // On the main thread, where the settings' pause comes too: the two can't cross.
        let _ = app.run_on_main_thread(move || retry(&a));
    });
}

fn retry(app: &AppHandle) {
    if PAUSED.load(Ordering::SeqCst) {
        return;
    }
    let st = app.state::<App>();
    let (s, before) = (st.settings.lock().clone(), st.taken.lock().clone());
    let still: Vec<String> = before.iter().filter(|t| !ACTIONS.iter().any(|(a, _)| a == t && reserve(app, a, s.hotkey(a)))).cloned().collect();
    let mut taken = st.taken.lock();
    // Unless the settings have changed meanwhile.
    if still != before && *taken == before {
        *taken = still;
        drop(taken);
        let _ = app.emit("info", state::info(app));
    }
}

/// Print Screen is set, but Windows may open its own Snipping Tool with it.
pub fn snipping(s: &Settings) -> bool {
    s.hotkeys.values().any(|k| k == PRINT_SCREEN) && native::snipping_key()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn combinations() {
        for (_, c) in ACTIONS.into_iter().filter(|a| !a.1.is_empty()) {
            assert!(parse(c).is_some(), "{c}");
        }
        for ok in ["cmd+shift+a", "win+f5", "f9", "printscreen", "alt+printscreen", "ctrl+arrowup", "ctrl+,", "ctrl+alt+shift+0", "shift+f1"] {
            assert!(parse(ok).is_some(), "{ok}");
        }
        for bad in ["", "a", "shift+a", "ctrl", "ctrl+nothing"] {
            assert!(parse(bad).is_none(), "{bad}");
        }
    }
}

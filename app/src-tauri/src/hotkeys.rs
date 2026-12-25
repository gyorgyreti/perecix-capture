//! Global hotkeys.

use std::str::FromStr;

use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::settings::ACTIONS;
use crate::state::App;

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

/// Reserves the combinations set; the ones that belong to another program go into the `taken` list.
pub fn register(app: &AppHandle) {
    let st = app.state::<App>();
    let s = st.settings.lock().clone();
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let mut taken = Vec::new();
    for (action, _) in ACTIONS {
        let combo = s.hotkey(action);
        if combo.is_empty() {
            continue;
        }
        let ok = parse(combo).is_some_and(|sc| {
            gs.on_shortcut(sc, move |app, _, ev| {
                if ev.state == ShortcutState::Pressed {
                    crate::capture::run(app, action, 0);
                }
            })
            .is_ok()
        });
        if !ok {
            taken.push(action.to_string());
        }
    }
    *st.taken.lock() = taken;
}

/// While a new combination is being pressed in the settings, the old ones must not start anything.
pub fn pause(app: &AppHandle, on: bool) {
    if on {
        let _ = app.global_shortcut().unregister_all();
    } else {
        register(app);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn combinations() {
        for (_, c) in ACTIONS {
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

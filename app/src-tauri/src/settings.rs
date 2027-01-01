//! Settings of each computer (`settings.json`).

use std::collections::BTreeMap;
use std::path::Path;

use capture_core::{library::write_atomic, names};
use capture_screen::Rect;
use perecix_tabs::window::Spot;
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub const PRINT_SCREEN: &str = "printscreen";
/// The key of a picture until 1.5. It goes on working beside Print Screen, which another program may hold and some keyboards
/// do not have.
pub const SPARE: &str = "ctrl+shift+1";

/// What can be started with a hotkey, with the default combination. Ctrl+Alt is avoided: on a Hungarian keyboard AltGr is
/// the same, and it types punctuation; Cmd+Shift+3, 4 and 5 are the Mac's own. A Mac's keyboard has no Print Screen.
/// Since 1.7 `area` takes a window or the whole screen too. `window` and `screen` still go straight to those: who had a key
/// for them keeps it, and a new install starts without one.
pub const ACTIONS: [(&str, &str); 7] = [
    ("area", if cfg!(windows) { PRINT_SCREEN } else { SPARE }),
    ("window", ""),
    ("screen", ""),
    ("again", "ctrl+shift+4"),
    ("bar", "ctrl+shift+5"),
    ("clipboard", "ctrl+shift+6"),
    ("video", "ctrl+shift+7"),
];

/// The area captured last, in the pixels of its screen.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Last {
    pub monitor: u32,
    pub rect: Rect,
}

/// How videos are recorded.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Recording {
    pub microphone: bool,
    /// What the computer plays.
    pub sound: bool,
    /// Clicks are marked with a ring.
    pub clicks: bool,
    /// Three seconds of countdown before it.
    pub count: bool,
}

impl Default for Recording {
    fn default() -> Self {
        Self { microphone: false, sound: true, clicks: true, count: true }
    }
}

/// How finished videos are saved: as the last time.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Saving {
    pub gif: bool,
    pub small: bool,
    pub sound: bool,
    /// Empty: "Perecix Capture" in the user's videos.
    pub folder: String,
}

impl Default for Saving {
    fn default() -> Self {
        Self { gif: false, small: false, sound: true, folder: String::new() }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// system | hu | en
    pub language: String,
    /// system | light | dark
    pub theme: String,
    /// Empty: turned off.
    pub hotkeys: BTreeMap<String, String>,
    /// Which defaults the hotkeys come from: 0 is from before Print Screen.
    #[serde(default)]
    pub keys: u32,
    /// The user has been shown once that Print Screen does not come here.
    pub told: bool,
    /// Empty: "Perecix Capture" in the user's pictures.
    pub folder: String,
    /// png | jpg | webp | pdf
    pub format: String,
    pub pattern: String,
    /// editor | preview | copy
    pub after: String,
    pub also_copy: bool,
    /// The selection is done when the button is released.
    pub quick: bool,
    pub delay: u32,
    pub pdf_notes: bool,
    /// The notes of Perecix Notes are not in the pictures.
    pub leave_notes: bool,
    /// The tab at the edge of the screen.
    pub tab: Spot,
    /// The middle of the screen the main window was on last, in the system's units.
    pub screen: Option<(f64, f64)>,
    /// The number of the next picture.
    pub number: u32,
    pub last: Option<Last>,
    pub video: Recording,
    pub film: Saving,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            language: "system".into(),
            theme: "system".into(),
            hotkeys: ACTIONS.iter().map(|(a, k)| (a.to_string(), k.to_string())).collect(),
            keys: 1,
            told: false,
            folder: String::new(),
            format: "png".into(),
            pattern: names::DEFAULT_PATTERN.into(),
            after: "editor".into(),
            also_copy: false,
            quick: true,
            delay: 5,
            pdf_notes: false,
            leave_notes: true,
            tab: Spot::default(),
            screen: None,
            number: 1,
            last: None,
            video: Recording::default(),
            film: Saving::default(),
        }
    }
}

impl Settings {
    pub fn load(path: &Path) -> Self {
        std::fs::read(path).ok().and_then(|b| serde_json::from_slice::<Self>(&b).ok()).unwrap_or_default().sanitized()
    }

    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        write_atomic(path, &serde_json::to_vec_pretty(self)?)
    }

    /// Changes one or more settings from the interface; unknown values are replaced by the default.
    pub fn patched(&self, patch: &Value) -> Result<Self, String> {
        let mut v = serde_json::to_value(self).map_err(|e| e.to_string())?;
        for (k, new) in patch.as_object().into_iter().flatten() {
            // The folder is chosen in the system's own dialog, the others are not the interface's business.
            if !["folder", "number", "last", "screen", "keys", "told"].contains(&k.as_str()) && v.get(k).is_some() {
                v[k] = new.clone();
            }
        }
        let mut s = serde_json::from_value::<Self>(v).map_err(|e| e.to_string())?;
        s.film.folder.clone_from(&self.film.folder);
        Ok(s.sanitized())
    }

    pub fn hotkey(&self, action: &str) -> &str {
        self.hotkeys.get(action).map_or("", String::as_str)
    }

    /// The combination that also starts a picture, if nothing else uses it.
    pub fn spare(&self) -> Option<&'static str> {
        (self.hotkey("area") == PRINT_SCREEN && !self.hotkeys.values().any(|k| k == SPARE)).then_some(SPARE)
    }

    pub fn sanitized(mut self) -> Self {
        let pick = |v: &mut String, allowed: &[&str]| {
            if !allowed.contains(&v.as_str()) {
                *v = allowed[0].into();
            }
        };
        pick(&mut self.language, &["system", "hu", "en"]);
        pick(&mut self.theme, &["system", "light", "dark"]);
        pick(&mut self.format, &["png", "jpg", "webp", "pdf"]);
        pick(&mut self.after, &["editor", "preview", "copy"]);
        self.hotkeys.retain(|k, _| ACTIONS.iter().any(|a| a.0 == k));
        for (action, key) in ACTIONS {
            self.hotkeys.entry(action.into()).or_insert_with(|| key.into());
        }
        if self.keys == 0 {
            // Who had the old default gets the new one; what was chosen stays.
            let free = !self.hotkeys.values().any(|k| k == PRINT_SCREEN);
            if let Some(area) = self.hotkeys.get_mut("area").filter(|k| free && k.as_str() == SPARE) {
                *area = ACTIONS[0].1.into();
            }
            self.keys = 1;
        }
        if self.pattern.trim().is_empty() {
            self.pattern = names::DEFAULT_PATTERN.into();
        }
        self.pattern = self.pattern.chars().filter(|c| !c.is_control()).take(120).collect();
        self.delay = self.delay.clamp(1, 60);
        self.number = self.number.max(1);
        self.tab = self.tab.sanitized();
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_known_and_allowed_settings_change() {
        let s = Settings::default()
            .patched(&json!({ "theme": "dark", "language": "xx", "folder": "/", "nothing": 1, "delay": 0, "pattern": " ", "film": { "gif": true, "folder": "/" }, "hotkeys": { "area": "", "window": "f8", "x": "a" } }))
            .unwrap();
        assert_eq!((s.theme.as_str(), s.language.as_str(), s.folder.as_str(), s.delay), ("dark", "system", "", 1));
        assert_eq!((s.hotkey("area"), s.hotkey("window"), s.hotkeys.len()), ("", "f8", ACTIONS.len()));
        assert_eq!(s.pattern, names::DEFAULT_PATTERN);
        assert_eq!((s.film.gif, s.film.sound, s.film.folder.as_str()), (true, true, ""));
        assert!(Settings::default().patched(&json!({ "delay": "soon" })).is_err());
    }

    #[test]
    fn print_screen_replaces_only_the_old_default() {
        let read = |keys: Value, n: u32| serde_json::from_value::<Settings>(json!({ "hotkeys": keys, "keys": n })).unwrap().sanitized();
        let old: Settings = serde_json::from_value(json!({ "hotkeys": { "area": SPARE } })).unwrap();
        let old = old.sanitized();
        assert_eq!((old.hotkey("area"), old.keys), (ACTIONS[0].1, 1));
        assert_eq!(old.spare(), cfg!(windows).then_some(SPARE));
        assert_eq!(read(json!({ "area": "f9" }), 0).hotkey("area"), "f9");
        assert_eq!(read(json!({ "area": "" }), 0).hotkey("area"), "");
        // Print Screen already starts something else.
        assert_eq!(read(json!({ "area": SPARE, "bar": PRINT_SCREEN }), 0).hotkey("area"), SPARE);
        // Chosen again after the change.
        assert_eq!(read(json!({ "area": SPARE }), 1).hotkey("area"), SPARE);
        assert_eq!(read(json!({ "area": PRINT_SCREEN, "window": SPARE }), 1).spare(), None);
        assert_eq!(read(json!({ "area": "f9" }), 1).spare(), None);
    }

    #[test]
    fn keys_of_the_separate_kinds_stay() {
        let read = |keys: Value| serde_json::from_value::<Settings>(json!({ "hotkeys": keys, "keys": 1 })).unwrap().sanitized();
        let old = read(json!({ "area": PRINT_SCREEN, "window": "ctrl+shift+2", "screen": "f9" }));
        assert_eq!((old.hotkey("window"), old.hotkey("screen")), ("ctrl+shift+2", "f9"));
        let new = Settings::default();
        assert_eq!((new.hotkey("window"), new.hotkey("screen"), new.hotkey("again")), ("", "", "ctrl+shift+4"));
    }

    #[test]
    fn an_older_file_is_read() {
        let s: Settings = serde_json::from_value(json!({ "theme": "dark" })).unwrap();
        assert_eq!((s.theme.as_str(), s.number, s.after.as_str()), ("dark", 1, "editor"));
        assert!(s.quick && !s.also_copy && s.leave_notes && s.tab.visible && s.video.sound && !s.video.microphone);
        assert_eq!(s.clone().sanitized().hotkey("video"), "ctrl+shift+7");
        // What was chosen, or saved by a version with other defaults, stays.
        let s: Settings = serde_json::from_value(json!({ "after": "preview", "quick": false })).unwrap();
        assert_eq!((s.quick, s.sanitized().after.as_str()), (false, "preview"));
    }
}

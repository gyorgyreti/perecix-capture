//! Settings of each computer (`settings.json`).

use std::collections::BTreeMap;
use std::path::Path;

use capture_core::{library::write_atomic, names};
use capture_screen::Rect;
use perecix_tabs::window::Spot;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// What can be started with a hotkey, with the default combination. Ctrl+Alt is avoided: on a Hungarian keyboard AltGr is
/// the same, and it types punctuation; Cmd+Shift+3, 4 and 5 are the Mac's own.
pub const ACTIONS: [(&str, &str); 7] = [
    ("area", "ctrl+shift+1"),
    ("window", "ctrl+shift+2"),
    ("screen", "ctrl+shift+3"),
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
            if !["folder", "number", "last"].contains(&k.as_str()) && v.get(k).is_some() {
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
            .patched(&json!({ "theme": "dark", "language": "xx", "folder": "/", "nothing": 1, "delay": 0, "pattern": " ", "film": { "gif": true, "folder": "/" }, "hotkeys": { "area": "", "x": "a" } }))
            .unwrap();
        assert_eq!((s.theme.as_str(), s.language.as_str(), s.folder.as_str(), s.delay), ("dark", "system", "", 1));
        assert_eq!((s.hotkey("area"), s.hotkey("window"), s.hotkeys.len()), ("", "ctrl+shift+2", ACTIONS.len()));
        assert_eq!(s.pattern, names::DEFAULT_PATTERN);
        assert_eq!((s.film.gif, s.film.sound, s.film.folder.as_str()), (true, true, ""));
        assert!(Settings::default().patched(&json!({ "delay": "soon" })).is_err());
    }

    #[test]
    fn an_older_file_is_read() {
        let s: Settings = serde_json::from_value(json!({ "theme": "dark" })).unwrap();
        assert_eq!((s.theme.as_str(), s.number, s.after.as_str()), ("dark", 1, "editor"));
        assert!(s.quick && !s.also_copy);
        assert!(s.leave_notes && s.tab.visible && s.video.sound && !s.video.microphone);
        assert_eq!(s.clone().sanitized().hotkey("video"), "ctrl+shift+7");
    }

    #[test]
    fn what_was_chosen_stays() {
        let s: Settings = serde_json::from_value(json!({ "after": "preview", "quick": false, "also_copy": true })).unwrap();
        let s = s.sanitized();
        assert_eq!((s.after.as_str(), s.quick, s.also_copy), ("preview", false, true));
    }
}

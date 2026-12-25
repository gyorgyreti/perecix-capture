//! The texts shown by the Rust side (tray, dialogs, errors) in Hungarian and English.
//! The interface's texts: `app/src/lib/messages.ts`.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Lang {
    Hu,
    En,
}

impl Lang {
    /// The language by the setting (`system`, `hu`, `en`); for `system` the system's.
    pub fn resolve(setting: &str) -> Self {
        match setting {
            "hu" => Lang::Hu,
            "en" => Lang::En,
            _ if sys_locale::get_locale().is_some_and(|l| l.to_lowercase().starts_with("hu")) => Lang::Hu,
            _ => Lang::En,
        }
    }
    pub fn code(self) -> &'static str {
        match self {
            Lang::Hu => "hu",
            Lang::En => "en",
        }
    }
}

const TEXTS: &[(&str, &str, &str)] = &[
    ("area", "Terület felvétele", "Capture an area"),
    ("window", "Ablak felvétele", "Capture a window"),
    ("screen", "Teljes képernyő", "Full screen"),
    ("again", "Előző terület újra", "Previous area again"),
    ("bar", "Felvétel…", "Capture…"),
    ("delay", "Késleltetve", "With a delay"),
    ("seconds", "{n} másodperc múlva", "In {n} seconds"),
    ("clipboard", "A vágólapon lévő kép megnyitása", "Open the picture on the clipboard"),
    ("library", "Könyvtár", "Library"),
    ("settings", "Beállítások", "Settings"),
    ("tab", "Fül a képernyő szélén", "Tab at the edge of the screen"),
    ("tab_name", "Perecix Capture fül", "Perecix Capture tab"),
    ("quit", "Kilépés", "Quit"),
    ("clipboard_name", "Vágólap", "Clipboard"),
    ("e_clipboard", "Nincs kép a vágólapon.", "There is no picture on the clipboard."),
    ("e_capture", "A képet nem sikerült elkészíteni.", "The picture could not be taken."),
    ("e_file", "A fájlt nem sikerült elmenteni.", "The file could not be saved."),
    ("e_gone", "Ez a kép már nincs meg.", "This picture is not there any more."),
    ("e_update_check", "A frissítést nem sikerült megkeresni.", "Could not check for updates."),
    ("e_update_none", "Nincs új verzió.", "There is no new version."),
    ("e_update_install", "A frissítés nem sikerült.", "The update failed."),
    ("e_autostart", "Az automatikus indulást nem sikerült átállítani.", "Starting with the computer could not be changed."),
];

pub fn t(lang: Lang, key: &str) -> &'static str {
    let row = TEXTS.iter().find(|r| r.0 == key);
    debug_assert!(row.is_some(), "no such text: {key}");
    row.map_or("", |r| if lang == Lang::Hu { r.1 } else { r.2 })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_text_is_there_once_in_both_languages() {
        for (i, (k, hu, en)) in TEXTS.iter().enumerate() {
            assert!(!hu.is_empty() && !en.is_empty(), "{k}");
            assert!(TEXTS[..i].iter().all(|r| r.0 != *k), "{k} twice");
        }
        assert_eq!((t(Lang::Hu, "quit"), t(Lang::En, "quit")), ("Kilépés", "Quit"));
    }
}

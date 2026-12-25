//! File names: made from the user's pattern, and allowed on every system, because the same files are used on a Mac and
//! on Windows.

use std::path::{Path, PathBuf};

use chrono::{DateTime, Local, TimeZone};

pub const DEFAULT_PATTERN: &str = "{date} {time} {app}";
const LONGEST: usize = 120;

pub struct Facts<'a> {
    /// When it was taken (ms).
    pub at: i64,
    pub app: &'a str,
    pub title: &'a str,
    pub number: u32,
}

/// Leaves out what Windows does not allow in a name, and what would be awkward anywhere (a dot at the ends).
pub fn clean(name: &str) -> String {
    let s: String = name.chars().map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { ' ' } else { c }).collect();
    let mut s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if s.chars().count() > LONGEST {
        s = s.chars().take(LONGEST).collect();
    }
    let s = s.trim_matches(|c| c == '.' || c == ' ').to_string();
    let stem = s.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = ["CON", "PRN", "AUX", "NUL"].contains(&stem.as_str())
        || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.ends_with(|c: char| c.is_ascii_digit()));
    if reserved {
        format!("_{s}")
    } else {
        s
    }
}

pub fn local(at: i64) -> DateTime<Local> {
    Local.timestamp_millis_opt(at).single().unwrap_or_else(Local::now)
}

pub fn from_pattern(pattern: &str, f: &Facts) -> String {
    let t = local(f.at);
    let made = pattern
        .replace("{date}", &t.format("%Y-%m-%d").to_string())
        .replace("{time}", &t.format("%H.%M.%S").to_string())
        .replace("{n}", &format!("{:04}", f.number))
        .replace("{app}", f.app)
        .replace("{title}", f.title);
    let name = clean(&made);
    if name.is_empty() {
        t.format("%Y-%m-%d %H.%M.%S").to_string()
    } else {
        name
    }
}

/// `name.ext` in the folder, or `name (2).ext` if that is taken.
pub fn free_path(dir: &Path, name: &str, ext: &str) -> PathBuf {
    let mut path = dir.join(format!("{name}.{ext}"));
    let mut n = 2;
    while path.exists() {
        path = dir.join(format!("{name} ({n}).{ext}"));
        n += 1;
    }
    path
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_allowed_everywhere() {
        assert_eq!(clean(" a/b\\c: d?.. "), "a b c d");
        assert_eq!(clean("nul"), "_nul");
        assert_eq!(clean("com1.x"), "_com1.x");
        assert_eq!(clean("comet"), "comet");
        assert_eq!(clean("..."), "");
        assert_eq!(clean("árvíztűrő\ttükörfúrógép"), "árvíztűrő tükörfúrógép");
        assert_eq!(clean(&"é".repeat(300)).chars().count(), LONGEST);
    }

    #[test]
    fn the_pattern_is_filled_in() {
        let at = Local.with_ymd_and_hms(2026, 3, 4, 5, 6, 7).unwrap().timestamp_millis();
        let f = Facts { at, app: "Sample: Browser", title: "Orders / March", number: 12 };
        assert_eq!(from_pattern(DEFAULT_PATTERN, &f), "2026-03-04 05.06.07 Sample Browser");
        assert_eq!(from_pattern("{n} {title}", &f), "0012 Orders March");
        assert_eq!(from_pattern("{app}", &Facts { app: "", ..f }), "2026-03-04 05.06.07");
    }

    #[test]
    fn a_taken_name_gets_a_number() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(free_path(d.path(), "a", "png"), d.path().join("a.png"));
        std::fs::write(d.path().join("a.png"), "").unwrap();
        std::fs::write(d.path().join("a (2).png"), "").unwrap();
        assert_eq!(free_path(d.path(), "a", "png"), d.path().join("a (3).png"));
    }
}

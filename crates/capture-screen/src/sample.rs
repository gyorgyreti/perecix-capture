//! Pictures from a folder instead of the real screen, if `PERECIX_CAPTURE_SAMPLE` names one:
//! `screens.json` = `{ "monitors": [Monitor], "windows": [Window], "notes": true if Perecix Notes is installed }`, and `screen-<id>.png` for every monitor.

use std::path::PathBuf;
use std::sync::OnceLock;

use serde::Deserialize;

use crate::{Monitor, Picture, Trouble, Window};

#[derive(Deserialize)]
struct Screens {
    monitors: Vec<Monitor>,
    windows: Vec<Window>,
    #[serde(default)]
    notes: bool,
}

pub struct Sample {
    folder: PathBuf,
    screens: Screens,
}

pub fn get() -> Option<&'static Sample> {
    static SAMPLE: OnceLock<Option<Sample>> = OnceLock::new();
    SAMPLE
        .get_or_init(|| {
            let folder = PathBuf::from(std::env::var_os("PERECIX_CAPTURE_SAMPLE")?);
            let text = std::fs::read(folder.join("screens.json")).expect("PERECIX_CAPTURE_SAMPLE has no screens.json");
            Some(Sample { folder, screens: serde_json::from_slice(&text).expect("screens.json") })
        })
        .as_ref()
}

impl Sample {
    pub fn monitors(&self) -> Vec<Monitor> {
        self.screens.monitors.clone()
    }
    pub fn windows(&self) -> Vec<Window> {
        self.screens.windows.clone()
    }
    pub fn notes(&self) -> bool {
        self.screens.notes
    }
    pub fn monitor(&self, m: &Monitor) -> Result<Picture, Trouble> {
        let bytes = std::fs::read(self.folder.join(format!("screen-{}.png", m.id))).map_err(|_| Trouble::Failed("no sample"))?;
        Picture::from_png(&bytes).ok_or(Trouble::Failed("bad sample"))
    }
    pub fn window(&self, w: &Window) -> Result<Picture, Trouble> {
        let m = self.screens.monitors.iter().find(|m| m.rect.has(w.rect.x, w.rect.y)).ok_or(Trouble::Failed("no monitor"))?;
        let r = &w.rect;
        self.monitor(m)?
            .part((r.x - m.rect.x) * m.scale, (r.y - m.rect.y) * m.scale, r.w * m.scale, r.h * m.scale)
            .ok_or(Trouble::Failed("no window"))
    }
}

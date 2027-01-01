//! Other systems: the program can be built there, but it sees only the sample screens.

use crate::{Monitor, Picture, Trouble, Window};

pub fn monitors() -> Vec<Monitor> {
    Vec::new()
}
pub fn windows(_main: Option<u64>) -> Vec<Window> {
    Vec::new()
}
pub fn monitor(_: &Monitor, _: &[u32]) -> Result<Picture, Trouble> {
    Err(Trouble::Failed("not on this system"))
}
pub fn window(_: &Window) -> Result<Picture, Trouble> {
    Err(Trouble::Failed("not on this system"))
}
pub fn in_front() -> (String, String) {
    Default::default()
}
pub fn notes_installed() -> bool {
    false
}
pub fn notes() -> Vec<u64> {
    Vec::new()
}
pub fn allowed() -> bool {
    true
}
pub fn ask() {}

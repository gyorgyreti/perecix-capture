//! Windows: Windows.Graphics.Capture gives the picture, WASAPI the sound, and Media Foundation writes and reads the files.

mod file;
mod foundation;
mod hear;
mod see;

use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::sync::Arc;

use windows::core::{Error, HRESULT, PCWSTR};
use windows::Win32::Foundation::{ERROR_DISK_FULL, POINT};
use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON};
use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;

pub use file::{Reader, Writer};
pub use see::eye;

use crate::record::{Hears, Source};
use crate::track::Ear;
use crate::{Microphone, Said, Trouble};

impl From<Error> for Trouble {
    fn from(e: Error) -> Self {
        if e.code() == HRESULT::from_win32(ERROR_DISK_FULL.0) {
            return Self::NoSpace;
        }
        Self::Failed(format!("{} ({:08x})", e.message(), e.code().0))
    }
}

/// Every thread has to say this once before it uses these parts of the system; saying it again does no harm.
fn thread() {
    let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
}

fn wide(p: &Path) -> Vec<u16> {
    p.as_os_str().encode_wide().chain([0]).collect()
}

pub fn able() -> bool {
    foundation::get().is_ok()
}

pub fn microphone() -> Microphone {
    // Nobody waits for what this thread does, but the caller may be the interface's own thread, which has its own rules.
    std::thread::spawn(hear::microphone).join().unwrap_or(Microphone::None)
}

/// Windows does not ask: its settings tell whether programs may hear the microphone.
pub fn ask_microphone() -> bool {
    false
}

pub fn listen(source: Source, ear: Arc<Ear>) -> Said<Box<dyn Hears>> {
    hear::listen(source, ear)
}

/// Where the pointer is, if a button is down.
pub fn pressed() -> Option<(f64, f64)> {
    let down = [VK_LBUTTON, VK_RBUTTON].iter().any(|k| unsafe { GetAsyncKeyState(i32::from(k.0)) } < 0);
    let mut p = POINT::default();
    (down && unsafe { GetCursorPos(&mut p) }.is_ok()).then(|| (f64::from(p.x), f64::from(p.y)))
}

pub fn free_space(file: &Path) -> Option<u64> {
    let folder = wide(file.parent()?);
    let mut free = 0;
    unsafe { GetDiskFreeSpaceExW(PCWSTR(folder.as_ptr()), Some(&mut free), None, None) }.ok()?;
    Some(free)
}

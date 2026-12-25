//! macOS: ScreenCaptureKit gives the picture and the computer's sound, AVFoundation the microphone, and it writes and reads
//! the files.

mod file;
mod source;

use std::path::Path;

use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::Bool;
use objc2_av_foundation::{AVAuthorizationStatus, AVCaptureDevice, AVMediaType, AVMediaTypeAudio};
use objc2_core_graphics::{CGEvent, CGEventSource, CGEventSourceStateID, CGMouseButton};
use objc2_foundation::NSError;

pub use file::{Reader, Writer};
pub use source::{eye, listen};

use crate::{Microphone, Trouble};

/// Something from one of the system's threads.
struct Sent<T>(T);
unsafe impl<T> Send for Sent<T> {}

fn trouble(e: &NSError) -> Trouble {
    // AVErrorDiskFull, NSFileWriteOutOfSpaceError, ENOSPC; SCStreamErrorUserDeclined.
    match e.code() {
        -11807 | 640 | 28 => Trouble::NoSpace,
        -3801 => Trouble::NoPermission,
        n => Trouble::Failed(format!("{} ({n})", e.localizedDescription())),
    }
}

fn audio() -> &'static AVMediaType {
    unsafe { AVMediaTypeAudio }.expect("AVFoundation")
}

pub fn able() -> bool {
    true
}

fn device() -> Option<Retained<AVCaptureDevice>> {
    unsafe { AVCaptureDevice::defaultDeviceWithMediaType(audio()) }
}

pub fn microphone() -> Microphone {
    if device().is_none() {
        return Microphone::None;
    }
    match unsafe { AVCaptureDevice::authorizationStatusForMediaType(audio()) } {
        AVAuthorizationStatus::Authorized => Microphone::Ready,
        AVAuthorizationStatus::NotDetermined => Microphone::Ask,
        _ => Microphone::Denied,
    }
}

pub fn ask_microphone() -> bool {
    let (tx, rx) = std::sync::mpsc::channel();
    let done = RcBlock::new(move |yes: Bool| {
        let _ = tx.send(yes.as_bool());
    });
    unsafe { AVCaptureDevice::requestAccessForMediaType_completionHandler(audio(), &done) };
    rx.recv().unwrap_or(false)
}

/// Where the pointer is, if a button is down.
pub fn pressed() -> Option<(f64, f64)> {
    let down = [CGMouseButton::Left, CGMouseButton::Right].iter().any(|b| CGEventSource::button_state(CGEventSourceStateID::CombinedSessionState, *b));
    if !down {
        return None;
    }
    let p = CGEvent::location(CGEvent::new(None).as_deref());
    Some((p.x, p.y))
}

pub fn free_space(file: &Path) -> Option<u64> {
    use std::os::unix::ffi::OsStrExt;
    let folder = std::ffi::CString::new(file.parent()?.as_os_str().as_bytes()).ok()?;
    let mut s: libc::statvfs = unsafe { std::mem::zeroed() };
    (unsafe { libc::statvfs(folder.as_ptr(), &mut s) } == 0).then(|| s.f_bavail as u64 * s.f_frsize)
}

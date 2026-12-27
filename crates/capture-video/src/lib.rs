//! Records the screen with sound, cuts the recording, and saves it as MP4 or GIF.
//!
//! What is the same on both systems is here, in plain Rust: the clock (`record.rs`), putting the sounds together
//! (`track.rs`), the marks of the clicks and the sizes (`pixels.rs`), the cuts (`export.rs`),
//! what is drawn on it (`paint.rs`) and the GIF (`gif.rs`).
//! `mac/` and `win/` only do what the system has to: they see the screen, hear the sound, and write and read MP4 (H.264 and
//! AAC) with the system's own encoders, so none is shipped with the app.
//!
//! A recording always has 30 pictures in a second, and 1600 samples of sound belong to each: a cut between two pictures is
//! exact in the sound too.

mod export;
mod gif;
mod paint;
mod pixels;
mod record;
mod sample;
mod track;

#[cfg(target_os = "macos")]
#[path = "mac/mod.rs"]
mod system;
#[cfg(windows)]
#[path = "win/mod.rs"]
mod system;
#[cfg(not(any(windows, target_os = "macos")))]
#[path = "none.rs"]
mod system;

use std::path::Path;

use capture_screen::{Monitor, Picture, Rect, Window};

pub use export::{export, kept, Export};
pub use paint::{Over, What};
/// For tests: where the mouse button is down on the sample screen.
pub use sample::PRESSED;
pub use record::{Made, Options, Recorder, Status};

/// Pictures in a second.
pub const FPS: u32 = 30;
/// Samples of sound in a second, for each of the two channels.
pub const RATE: u32 = 48_000;
/// Samples that belong to one picture.
pub const PER_PICTURE: usize = (RATE / FPS) as usize;
/// The sound's height is noted this many times in a second, for drawing it.
pub const PEAKS: u32 = 50;

#[derive(Clone, Debug, PartialEq)]
pub enum Trouble {
    /// The Mac does not let the app see the screen.
    NoPermission,
    /// The disk is full.
    NoSpace,
    /// The recorded window has closed, or the screen was taken away.
    Gone,
    /// This Windows has no encoder (its "N" edition comes without one).
    NoEncoder,
    /// Asked to stop.
    Stopped,
    Failed(String),
}

impl Trouble {
    pub(crate) fn failed(what: &str) -> Self {
        Self::Failed(what.into())
    }
}

impl std::fmt::Display for Trouble {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        write!(f, "{self:?}")
    }
}

impl From<std::io::Error> for Trouble {
    fn from(e: std::io::Error) -> Self {
        if e.kind() == std::io::ErrorKind::StorageFull { Self::NoSpace } else { Self::Failed(e.to_string()) }
    }
}

pub type Said<T> = Result<T, Trouble>;

/// What is recorded.
#[derive(Clone, Debug)]
pub enum Target {
    /// A part of a screen, in the system's own units, like everything of `capture-screen`; the whole of it is a part too.
    Area(Monitor, Rect),
    /// One window, wherever it goes, also if others cover it. The screen it is on tells its magnification.
    Window(Monitor, Window),
}

/// What can be known about a finished recording.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Info {
    pub w: u32,
    pub h: u32,
    pub pictures: u64,
    pub sound: bool,
}

/// Whether there is a microphone and it may be used.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Microphone {
    None,
    /// The Mac was told not to let the app hear it.
    Denied,
    /// The Mac will ask the user at the first use.
    Ask,
    Ready,
}

/// For tests: as if the computer had no microphone.
pub static NO_MICROPHONE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn microphone() -> Microphone {
    if NO_MICROPHONE.load(std::sync::atomic::Ordering::Relaxed) {
        return Microphone::None;
    }
    if capture_screen::testing() {
        return Microphone::Ready;
    }
    system::microphone()
}

/// Makes the system ask the user, if it has not asked yet, and waits for the answer.
pub fn ask_microphone() -> bool {
    match microphone() {
        Microphone::Ask => system::ask_microphone(),
        m => m == Microphone::Ready,
    }
}

/// Whether this computer can write a video at all.
pub fn able() -> bool {
    system::able()
}

pub fn info(file: &Path) -> Said<Info> {
    Ok(system::Reader::open(file, false)?.info())
}

/// One picture of a recording; the last one if there are not so many.
pub fn picture(file: &Path, n: u64) -> Said<Picture> {
    let mut r = system::Reader::open(file, false)?;
    let mut n = n.min(r.info().pictures.saturating_sub(1));
    let mut out = None;
    // The length of the file may be that of its sound, which is a little longer.
    for _ in 0..4 {
        r.seek(n)?;
        if r.next(&mut |_, shot| out = Some(pixels::to_picture(shot)))? {
            break;
        }
        n = n.saturating_sub(1);
    }
    out.ok_or_else(|| Trouble::failed("there is no such picture"))
}

//! Recording: a thread that looks at the screen, listens, and writes both into the file at an even pace.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::{mpsc, Arc};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use capture_screen::Rect;
use parking_lot::Mutex;

use crate::pixels::{self, Shot};
use crate::track::{peak, Clock, Ear, Sample, Track};
use crate::{sample, system, Info, Said, Target, Trouble, FPS, PEAKS, PER_PICTURE, RATE};

/// The sound is written this much later than it is heard: by then every source has given its part.
const BEHIND: usize = RATE as usize / 5;
/// The mark of a click goes away in this time after the button is let go.
const FADES: f64 = 0.35;
/// The first picture has to come in this time.
const PATIENCE: Duration = Duration::from_secs(8);
/// With less free space than this no recording goes on: the end of the file still has to fit.
const SPARE: u64 = 300 << 20;

/// Sees one screen or one window.
pub trait Eye {
    /// Whether there is a newer picture than at the last look.
    fn look(&mut self) -> Said<bool>;
    /// The newest one; nothing if none has come yet.
    fn show(&self, f: &mut dyn FnMut(&Shot));
}

/// Hears until it is dropped.
pub trait Hears {}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Source {
    Microphone,
    Computer,
}

#[derive(Clone, Debug, Default)]
pub struct Options {
    pub microphone: bool,
    /// What the computer plays.
    pub sound: bool,
    /// Clicks are marked with a ring.
    pub clicks: bool,
    /// The notes of Perecix Notes are left out. (On Windows they leave themselves out, see `perecix-tabs`.)
    pub leave_notes: bool,
    /// On a Mac this program's windows are not recorded, except the one with this number.
    pub own: Option<u32>,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Status {
    pub seconds: f64,
    /// How loud the microphone is, 0 to 1.
    pub level: f32,
    pub paused: bool,
    /// It has ended by itself: `finish` tells why.
    pub ended: bool,
}

/// A finished recording.
#[derive(Clone, Debug)]
pub struct Made {
    pub info: Info,
    /// The height of the sound, `PEAKS` times in a second; empty without sound.
    pub peaks: Vec<u8>,
    /// Why it ended by itself. What was recorded until then is there.
    pub trouble: Option<Trouble>,
}

#[derive(Default)]
struct Shared {
    clock: Arc<Clock>,
    stop: AtomicBool,
    paused: AtomicBool,
    ended: AtomicBool,
    level: AtomicU8,
}

pub struct Recorder {
    shared: Arc<Shared>,
    file: PathBuf,
    thread: Option<JoinHandle<Said<Made>>>,
}

impl Recorder {
    /// Comes back when the first picture is there.
    pub fn start(target: Target, options: Options, file: &Path) -> Said<Self> {
        let shared = Arc::new(Shared::default());
        let (tx, rx) = mpsc::channel();
        let (s, f) = (shared.clone(), file.to_path_buf());
        let thread = std::thread::spawn(move || {
            let out = run(&target, &options, &f, &s, &tx);
            s.ended.store(true, Ordering::SeqCst);
            out
        });
        let mut me = Self { shared, file: file.to_path_buf(), thread: Some(thread) };
        if rx.recv().is_ok() {
            return Ok(me);
        }
        // It ended before the first picture.
        let why = me.join().err().unwrap_or_else(|| Trouble::failed("it did not start"));
        Err(why)
    }

    pub fn pause(&self, on: bool) {
        self.shared.paused.store(on, Ordering::SeqCst);
        self.shared.clock.go(!on);
    }

    pub fn status(&self) -> Status {
        let s = &self.shared;
        let paused = s.paused.load(Ordering::SeqCst);
        let level = if paused { 0.0 } else { f32::from(s.level.load(Ordering::Relaxed)) / 255.0 };
        Status { seconds: s.clock.seconds(), level, paused, ended: s.ended.load(Ordering::SeqCst) }
    }

    fn join(&mut self) -> Said<Made> {
        self.shared.stop.store(true, Ordering::SeqCst);
        let out = self.thread.take().map(JoinHandle::join);
        let out = out.and_then(Result::ok).unwrap_or_else(|| Err(Trouble::failed("the recorder has crashed")));
        if out.is_err() {
            let _ = std::fs::remove_file(&self.file);
        }
        out
    }

    /// Ends it. If nothing usable was recorded, the file is deleted.
    pub fn finish(mut self) -> Said<Made> {
        self.join()
    }

    /// Ends it, and deletes what was recorded.
    pub fn discard(mut self) {
        let _ = self.join();
        let _ = std::fs::remove_file(&self.file);
    }
}

impl Drop for Recorder {
    fn drop(&mut self) {
        if self.thread.is_some() {
            let _ = self.join();
        }
    }
}

/// The clicks to be marked.
struct Clicks {
    /// Where the target is on the screen, in the system's units, and the pixels of a unit.
    place: Rect,
    scale: f64,
    radius: f64,
    window: Option<u64>,
    at: Option<(f64, f64)>,
    since: Option<Instant>,
}

impl Clicks {
    fn new(t: &Target, size: (u32, u32)) -> Self {
        let (m, place, window) = match t {
            Target::Area(m, r) => (m, *r, None),
            Target::Window(m, w) => (m, w.rect, Some(w.id)),
        };
        let scale = f64::from(size.0) / place.w.max(1.0);
        Self { place, scale, radius: 22.0 * m.zoom / m.scale * scale, window, at: None, since: None }
    }
    /// Whether the mark has changed.
    fn look(&mut self) -> bool {
        let before = (self.at, self.strength() > 0.0);
        if let Some((x, y)) = sample::pressed().unwrap_or_else(system::pressed) {
            if let (None, Some(id)) = (self.since.filter(|s| s.elapsed().as_secs_f64() < 0.1), self.window) {
                // The window may have been moved.
                if let Some(w) = capture_screen::windows(Some(id)).into_iter().find(|w| w.id == id) {
                    self.place = w.rect;
                }
            }
            self.at = Some(((x - self.place.x) * self.scale, (y - self.place.y) * self.scale));
            self.since = Some(Instant::now());
        } else if self.strength() == 0.0 {
            self.at = None;
        }
        before != (self.at, self.strength() > 0.0) || self.at.is_some()
    }
    fn strength(&self) -> f64 {
        self.since.map_or(0.0, |s| (1.0 - s.elapsed().as_secs_f64() / FADES).clamp(0.0, 1.0))
    }
}

fn run(target: &Target, options: &Options, file: &Path, shared: &Shared, ready: &mpsc::Sender<()>) -> Said<Made> {
    let test = capture_screen::testing();
    if system::free_space(file).is_some_and(|n| n < SPARE) {
        return Err(Trouble::NoSpace);
    }
    let (rect, scale) = match target {
        Target::Area(m, r) => (r, m.scale),
        Target::Window(m, w) => (&w.rect, m.scale),
    };
    let size = pixels::fitting(rect.w * scale, rect.h * scale);
    let mut eye: Box<dyn Eye> = if test { Box::new(sample::Screen::open(target)?) } else { system::eye(target, size, options)? };

    let mut ears: Vec<(Source, Arc<Ear>, Box<dyn Hears>)> = Vec::new();
    for (on, source) in [(options.microphone, Source::Microphone), (options.sound, Source::Computer)] {
        if on && (source == Source::Computer || crate::microphone() == crate::Microphone::Ready) {
            let ear = Arc::new(Ear { clock: shared.clock.clone(), track: Mutex::new(Track::default()) });
            // Without one of the sounds there is still a video.
            match if test { sample::listen(source, ear.clone()) } else { system::listen(source, ear.clone()) } {
                Ok(h) => ears.push((source, ear, h)),
                Err(t) => eprintln!("no {source:?}: {t}"),
            }
        }
    }

    let begun = Instant::now();
    while !eye.look()? {
        if shared.stop.load(Ordering::SeqCst) {
            return Err(Trouble::Stopped);
        }
        if begun.elapsed() > PATIENCE {
            return Err(Trouble::failed("the system gave no picture"));
        }
        std::thread::sleep(Duration::from_millis(4));
    }
    let mut writer = system::Writer::create(file, size, bits(size), !ears.is_empty(), true)?;
    let mut clicks = options.clicks.then(|| Clicks::new(target, size));
    draw(&mut writer, eye.as_ref(), clicks.as_ref())?;
    shared.clock.go(true);
    let _ = ready.send(());

    let (mut pictures, mut heard, mut peaks, mut trouble) = (0u64, 0usize, Vec::new(), None);
    let (mut changed, mut spaced) = (false, Instant::now());
    loop {
        let stop = shared.stop.load(Ordering::SeqCst);
        let due = (shared.clock.seconds() * f64::from(FPS)) as u64;
        match eye.look() {
            Ok(new) => changed |= new,
            Err(t) => trouble = Some(t),
        }
        if let Some(c) = &mut clicks {
            changed |= c.look();
        }
        if spaced.elapsed() > Duration::from_secs(2) {
            spaced = Instant::now();
            if system::free_space(file).is_some_and(|n| n < SPARE) {
                trouble = Some(Trouble::NoSpace);
            }
        }
        let wrote = (|| {
            // If the computer was busy, the one before stands in for the missed ones: a new one belongs to now.
            while pictures < due {
                writer.picture(pictures)?;
                pictures += 1;
            }
            if pictures == due {
                if std::mem::take(&mut changed) {
                    draw(&mut writer, eye.as_ref(), clicks.as_ref())?;
                }
                writer.picture(pictures)?;
                pictures += 1;
            }
            let until = (pictures as usize * PER_PICTURE).saturating_sub(BEHIND);
            if !ears.is_empty() && until > heard {
                write_sound(&mut writer, &ears, heard, until, &mut peaks, shared)?;
                heard = until;
            }
            Ok(())
        })();
        if let Err(t) = wrote {
            trouble = Some(t);
        }
        if stop || trouble.is_some() {
            break;
        }
        std::thread::sleep(Duration::from_millis(5));
    }
    // The sound of the last moments is still on its way.
    if !ears.is_empty() && !matches!(trouble, Some(Trouble::Failed(_))) {
        if !shared.paused.load(Ordering::SeqCst) {
            std::thread::sleep(Duration::from_millis(BEHIND as u64 * 1000 / u64::from(RATE)));
        }
        let _ = write_sound(&mut writer, &ears, heard, pictures as usize * PER_PICTURE, &mut peaks, shared);
    }
    shared.clock.go(false);
    drop(ears);
    drop(eye);
    writer.finish(pictures)?;
    let sound = !peaks.is_empty();
    Ok(Made { info: Info { w: size.0, h: size.1, pictures, sound }, peaks, trouble })
}

/// What a recording may take in a second at most. A still screen takes far less.
fn bits((w, h): (u32, u32)) -> u32 {
    (f64::from(w) * f64::from(h) * f64::from(FPS) * 0.12).clamp(1.5e6, 30e6) as u32
}

fn draw(writer: &mut system::Writer, eye: &dyn Eye, clicks: Option<&Clicks>) -> Said<()> {
    writer.draw(&mut |sheet| {
        eye.show(&mut |shot| pixels::put(shot, sheet));
        if let Some((c, (x, y))) = clicks.and_then(|c| Some((c, c.at?))) {
            pixels::ring(sheet, x, y, c.radius, c.strength());
        }
    })
}

fn write_sound(writer: &mut system::Writer, ears: &[(Source, Arc<Ear>, Box<dyn Hears>)], from: usize, until: usize, peaks: &mut Vec<u8>, shared: &Shared) -> Said<()> {
    let mut all: Vec<Sample> = vec![[0.0; 2]; until - from];
    for (source, ear, _) in ears {
        if *source == Source::Microphone {
            let mut own = vec![[0.0; 2]; all.len()];
            ear.track.lock().take(until as i64, &mut own);
            shared.level.store(peak(&own), Ordering::Relaxed);
            for (a, o) in all.iter_mut().zip(own) {
                *a = [a[0] + o[0], a[1] + o[1]];
            }
        } else {
            ear.track.lock().take(until as i64, &mut all);
        }
    }
    for s in all.iter_mut().flatten() {
        *s = s.clamp(-1.0, 1.0);
    }
    // One height for every fiftieth of a second, wherever the pieces are cut.
    let each = (RATE / PEAKS) as usize;
    let mut at = from;
    while at < until {
        let end = ((at / each + 1) * each).min(until);
        let p = peak(&all[at - from..end - from]);
        match peaks.get_mut(at / each) {
            Some(q) => *q = p.max(*q),
            None => peaks.push(p),
        }
        at = end;
    }
    writer.sound(all)
}

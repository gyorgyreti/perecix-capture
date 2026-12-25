//! A screen, a microphone and a computer that plays something, all made up, for tests (`PERECIX_CAPTURE_SAMPLE`, see
//! `capture-screen`): the picture of the sample screen with a square that goes round once in 2 seconds, and in the first
//! tenth of every second a white flash in its corner with a beep. So it can be measured whether they are together.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use capture_screen::Picture;
use parking_lot::Mutex;

use crate::pixels::Shot;
use crate::record::{Eye, Hears, Source};
use crate::track::{Ear, Sample};
use crate::{Said, Target, Trouble, RATE};

/// The flash and the square are this large.
const SIDE: usize = 64;
/// What the beep and the flash count from.
static ZERO: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();
/// For tests: where the mouse button is down.
pub static PRESSED: Mutex<Option<(f64, f64)>> = Mutex::new(None);

fn time() -> f64 {
    ZERO.get_or_init(Instant::now).elapsed().as_secs_f64()
}

/// `None`: it is not a test, the real mouse counts.
pub fn pressed() -> Option<Option<(f64, f64)>> {
    capture_screen::testing().then(|| *PRESSED.lock())
}

pub struct Screen {
    still: Picture,
    now: Vec<u8>,
    seen: u64,
}

impl Screen {
    pub fn open(target: &Target) -> Said<Self> {
        let bad = |_| Trouble::failed("no sample");
        let still = match target {
            Target::Window(_, w) => capture_screen::window(w).map_err(bad)?,
            Target::Area(m, r) => {
                let p = capture_screen::monitor(m, &[]).map_err(bad)?;
                p.part((r.x - m.rect.x) * m.scale, (r.y - m.rect.y) * m.scale, r.w * m.scale, r.h * m.scale).ok_or_else(|| Trouble::failed("empty"))?
            }
        };
        Ok(Self { still, now: Vec::new(), seen: u64::MAX })
    }
}

impl Eye for Screen {
    fn look(&mut self) -> Said<bool> {
        let (t, w, h) = (time(), self.still.w as usize, self.still.h as usize);
        let n = (t * 60.0) as u64;
        if n == self.seen {
            return Ok(false);
        }
        self.seen = n;
        self.now.clear();
        self.now.extend(self.still.data.chunks_exact(4).flat_map(|p| [p[2], p[1], p[0], 255]));
        let mut square = |x: usize, y: usize, c: [u8; 4]| {
            for row in y..(y + SIDE).min(h) {
                for p in self.now[row * w * 4..][x.min(w) * 4..(x + SIDE).min(w) * 4].chunks_exact_mut(4) {
                    p.copy_from_slice(&c);
                }
            }
        };
        let a = t * std::f64::consts::PI;
        let at = |v: f64, all: usize| ((v * 0.35 + 0.5) * all.saturating_sub(SIDE) as f64) as usize;
        square(at(a.cos(), w), at(a.sin(), h), [40, 60, 210, 255]);
        square(0, 0, if t.fract() < 0.1 { [255; 4] } else { [20, 20, 20, 255] });
        Ok(true)
    }
    fn show(&self, f: &mut dyn FnMut(&Shot)) {
        let (w, h) = (self.still.w as usize, self.still.h as usize);
        f(&Shot { w, h, stride: w * 4, data: &self.now });
    }
}

struct Plays(Arc<AtomicBool>);

impl Hears for Plays {}
impl Drop for Plays {
    fn drop(&mut self) {
        self.0.store(true, Ordering::Relaxed);
    }
}

/// The computer beeps every second, and gives nothing between two beeps, as Windows does; the microphone hums.
pub fn listen(source: Source, ear: Arc<Ear>) -> Said<Box<dyn Hears>> {
    let over = Arc::new(AtomicBool::new(false));
    let end = over.clone();
    std::thread::spawn(move || {
        let mut from = time();
        while !end.load(Ordering::Relaxed) {
            std::thread::sleep(Duration::from_millis(10));
            let until = time();
            let n = ((until - from) * f64::from(RATE)) as usize;
            let piece: Vec<Sample> = (0..n)
                .map(|i| {
                    let t = from + i as f64 / f64::from(RATE);
                    let tone = |hz: f64| (t * hz * std::f64::consts::TAU).sin() as f32;
                    match source {
                        Source::Computer => [if t.fract() < 0.1 { tone(880.0) * 0.5 } else { 0.0 }; 2],
                        Source::Microphone => [tone(220.0) * 0.1; 2],
                    }
                })
                .collect();
            from = until;
            if source == Source::Microphone || piece.iter().any(|s| s[0] != 0.0) {
                ear.heard(&piece);
            }
        }
    });
    Ok(Box::new(Plays(over)))
}

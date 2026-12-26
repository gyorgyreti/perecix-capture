//! The sounds that come from outside: each at its own time, in pieces of any length, or not at all while there is silence.
//! They are put on one time line here.

use std::collections::VecDeque;
use std::time::Instant;

use parking_lot::Mutex;

use crate::RATE;

/// Left and right.
pub type Sample = [f32; 2];

/// A piece that comes a little earlier or later than it should still follows the one before without a gap.
const LOOSE: i64 = RATE as i64 * 60 / 1000;

/// The time of the recording: it does not go on while it is paused.
#[derive(Default)]
pub struct Clock(Mutex<Going>);

#[derive(Default)]
struct Going {
    /// `None`: it stands.
    since: Option<Instant>,
    /// Seconds before that.
    before: f64,
}

impl Clock {
    pub fn go(&self, on: bool) {
        self.go_at(on, Instant::now());
    }
    fn go_at(&self, on: bool, now: Instant) {
        let mut g = self.0.lock();
        match (g.since, on) {
            (None, true) => g.since = Some(now),
            (Some(s), false) => {
                g.before += now.saturating_duration_since(s).as_secs_f64();
                g.since = None;
            }
            _ => {}
        }
    }
    /// Seconds recorded so far.
    pub fn seconds(&self) -> f64 {
        let g = self.0.lock();
        g.before + g.since.map_or(0.0, |s| s.elapsed().as_secs_f64())
    }
    /// The sample that is heard at `t`; `None` while it stands.
    fn sample(&self, t: Instant) -> Option<i64> {
        let g = self.0.lock();
        let s = g.since?;
        let after = if t >= s { (t - s).as_secs_f64() } else { -(s - t).as_secs_f64() };
        Some(((g.before + after) * f64::from(RATE)).round() as i64)
    }
}

#[derive(Default)]
pub struct Track {
    /// What sample `data` begins with.
    base: i64,
    data: VecDeque<Sample>,
}

impl Track {
    /// A piece whose first sample belongs to `at`.
    pub fn put(&mut self, at: i64, piece: &[Sample]) {
        let late = at - (self.base + self.data.len() as i64);
        let mut skip = 0;
        if late > LOOSE {
            self.data.extend(std::iter::repeat_n([0.0; 2], late as usize));
        } else if late < -LOOSE {
            skip = (-late) as usize;
        }
        self.data.extend(piece.iter().skip(skip));
    }

    /// Everything before `until`, added to `out`, which begins where the one before ended. What has not come is silence.
    pub fn take(&mut self, until: i64, out: &mut [Sample]) {
        let n = (until - self.base).max(0) as usize;
        debug_assert_eq!(n, out.len());
        for (o, s) in out.iter_mut().zip(self.data.drain(..n.min(self.data.len()))) {
            o[0] += s[0];
            o[1] += s[1];
        }
        self.base = self.base.max(until);
    }
}

/// Where a source of sound puts what it hears.
pub struct Ear {
    pub clock: std::sync::Arc<Clock>,
    pub track: Mutex<Track>,
}

impl Ear {
    /// A piece that has just ended.
    pub fn heard(&self, piece: &[Sample]) {
        let start = Instant::now() - std::time::Duration::from_secs_f64(piece.len() as f64 / f64::from(RATE));
        if let Some(at) = self.clock.sample(start) {
            self.track.lock().put(at, piece);
        }
    }
}

/// The loudest of them, 0 to 255.
pub fn peak(s: &[Sample]) -> u8 {
    (s.iter().fold(0.0f32, |m, v| m.max(v[0].abs()).max(v[1].abs())).min(1.0) * 255.0).round() as u8
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    fn take(t: &mut Track, from: i64, until: i64) -> Vec<f32> {
        let mut out = vec![[0.0; 2]; (until - from) as usize];
        t.take(until, &mut out);
        out.iter().map(|s| s[0]).collect()
    }

    #[test]
    fn pieces_follow_each_other_and_gaps_are_silent() {
        let mut t = Track::default();
        t.put(0, &[[1.0; 2]; 100]);
        // A little late: no gap is heard.
        t.put(150, &[[2.0; 2]; 100]);
        assert_eq!(take(&mut t, 0, 200), [vec![1.0; 100], vec![2.0; 100]].concat());
        // Nothing for long, then something again.
        assert_eq!(take(&mut t, 200, 10_000), vec![0.0; 9_800]);
        t.put(20_000, &[[3.0; 2]; 10]);
        let got = take(&mut t, 10_000, 20_010);
        assert!(got[..10_000].iter().all(|v| *v == 0.0) && got[10_000..] == [3.0; 10]);
        // What comes too late is not heard later.
        t.put(10_010, &[[4.0; 2]; 10_005]);
        assert_eq!(take(&mut t, 20_010, 20_020), [vec![4.0; 5], vec![0.0; 5]].concat());
    }

    #[test]
    fn the_clock_stands_while_paused() {
        let (c, a) = (Clock::default(), Instant::now());
        let s = |n: u64| Duration::from_secs(n);
        assert_eq!(c.sample(a), None);
        c.go_at(true, a);
        assert_eq!(c.sample(a + s(2)), Some(96_000));
        c.go_at(false, a + s(3));
        assert_eq!(c.sample(a + s(4)), None);
        c.go_at(true, a + s(10));
        assert_eq!(c.sample(a + s(11)), Some(4 * 48_000));
    }
}

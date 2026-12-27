//! Making a new video of the parts that are kept, with what was drawn on them.

use std::path::Path;

use crate::paint::{Over, Painter};
use crate::pixels::{put, Shot};
use crate::track::Sample;
use crate::{gif, pixels, system, Said, Trouble, FPS, PER_PICTURE};

/// Where two parts meet, the sound goes down and up again in this many samples: without it a click is heard.
const SOFT: usize = 240;
/// The sound is given this many pictures earlier.
const AHEAD: u64 = 2 * FPS as u64;
/// A GIF has every third picture: 10 in a second.
const GIF_EVERY: u64 = 3;

#[derive(Clone, Debug)]
pub struct Export {
    /// The parts that are kept, as `kept` gives them: the first picture, and the one after the last.
    pub keep: Vec<(u64, u64)>,
    pub gif: bool,
    /// At most this wide.
    pub width: Option<u32>,
    pub sound: bool,
    /// What is drawn on it, the lowest first.
    pub over: Vec<Over>,
}

/// What remains of a recording after the cuts; `only`: just from this part of it.
pub fn kept(pictures: u64, cuts: &[(u64, u64)], only: Option<(u64, u64)>) -> Vec<(u64, u64)> {
    let (from, to) = only.unwrap_or((0, pictures));
    let mut cuts = cuts.to_vec();
    cuts.sort_unstable();
    let (mut out, mut at, to) = (Vec::new(), from, to.min(pictures));
    for (a, b) in cuts {
        if a.min(to) > at {
            out.push((at, a.min(to)));
        }
        at = at.max(b);
    }
    if at < to {
        out.push((at, to));
    }
    out
}

/// The sound of the kept parts, one picture's after the other.
struct Sound<'a> {
    reader: system::Reader,
    keep: &'a [(u64, u64)],
    /// Which part, and which picture of the recording is the next.
    part: usize,
    at: Option<u64>,
}

impl Sound<'_> {
    fn next(&mut self) -> Said<Option<Vec<Sample>>> {
        let Some(&(a, b)) = self.keep.get(self.part) else { return Ok(None) };
        let at = match self.at {
            Some(at) => at,
            None => {
                self.reader.seek(a)?;
                a
            }
        };
        let mut piece = self.reader.sound(PER_PICTURE)?;
        if at == a && self.part > 0 {
            soften(piece.iter_mut());
        }
        self.at = Some(at + 1);
        if at + 1 == b {
            self.part += 1;
            self.at = None;
            if self.part < self.keep.len() {
                soften(piece.iter_mut().rev());
            }
        }
        Ok(Some(piece))
    }
}

/// Writes it. `progress` hears how much is done, 0 to 1, and tells whether to go on. If it does not end well, no file remains.
pub fn export(from: &Path, e: &Export, to: &Path, progress: &mut dyn FnMut(f64) -> bool) -> Said<()> {
    let out = write(from, e, to, progress);
    if out.is_err() {
        let _ = std::fs::remove_file(to);
    }
    out
}

fn write(from: &Path, e: &Export, to: &Path, progress: &mut dyn FnMut(f64) -> bool) -> Said<()> {
    let info = system::Reader::open(from, false)?.info();
    let all: u64 = e.keep.iter().map(|(a, b)| b - a).sum();
    if all == 0 {
        return Err(Trouble::failed("nothing is kept"));
    }
    let k = e.width.map_or(1.0, |w| (f64::from(w) / f64::from(info.w)).min(1.0));
    let sound = e.sound && info.sound && !e.gif;
    let mut painter = Painter::new(&e.over, &e.keep, info.w, info.h)?;
    if painter.is_none() && !e.gif && k == 1.0 && sound == info.sound && e.keep == [(0, info.pictures)] {
        // Nothing has to be changed.
        std::fs::copy(from, to)?;
        progress(1.0);
        return Ok(());
    }
    let (w, h) = pixels::fitting(f64::from(info.w) * k, f64::from(info.h) * k);

    enum Out {
        Mp4(system::Writer),
        Gif(Box<gif::Gif>),
    }
    impl Out {
        fn draw(&mut self, shot: &Shot) -> Said<()> {
            match self {
                Out::Mp4(w) => w.draw(&mut |sheet| put(shot, sheet)),
                Out::Gif(g) => {
                    g.draw(&mut |sheet| put(shot, sheet));
                    Ok(())
                }
            }
        }
    }
    let mut out = if e.gif {
        Out::Gif(Box::new(gif::Gif::create(to, w, h)?))
    } else {
        // The same quality as the recording has, or what this size needs at most.
        let seconds = info.pictures.max(1) as f64 / f64::from(FPS);
        let was = std::fs::metadata(from)?.len() as f64 * 8.0 / seconds;
        let most = f64::from(w) * f64::from(h) * f64::from(FPS) * 0.12;
        let bits = (was * k.powf(1.5) * 1.3).clamp(1e6, most.max(1.5e6));
        Out::Mp4(system::Writer::create(to, (w, h), bits as u32, sound, false)?)
    };
    let mut reader = system::Reader::open(from, false)?;
    let mut ears = if sound { Some(Sound { reader: system::Reader::open(from, true)?, keep: &e.keep, part: 0, at: None }) } else { None };
    let mut heard = 0;
    let (mut n, mut place) = (0u64, None);
    for &(a, b) in &e.keep {
        if place != Some(a) {
            reader.seek(a)?;
        }
        let mut have = None;
        for want in a..b {
            // A GIF only needs some of them, but every one has to be read.
            let used = !e.gif || n.is_multiple_of(GIF_EVERY);
            while have.is_none_or(|h| h < want) {
                let mut bad = None;
                let more = reader.next(&mut |number, shot| {
                    have = Some(number);
                    // If the wanted one is missing, the one before it stays, unless it is the first.
                    if number >= want.saturating_sub(GIF_EVERY) {
                        bad = match &mut painter {
                            Some(p) => p.see(number, shot).err(),
                            None if used => out.draw(shot).err(),
                            None => None,
                        };
                    }
                })?;
                if let Some(t) = bad {
                    return Err(t);
                }
                if !more {
                    break;
                }
            }
            // By the place in the recording, not by the picture that is there: a drawing begins on time even if one is missing.
            if let (Some(p), true) = (&mut painter, used) {
                if let Some(shot) = p.paint(want)? {
                    out.draw(&shot)?;
                }
            }
            match &mut out {
                Out::Mp4(w) => {
                    // The encoder of the sound needs to be a little ahead.
                    while let (Some(s), true) = (&mut ears, heard < n + AHEAD) {
                        heard += 1;
                        match s.next()? {
                            Some(piece) => w.sound(piece)?,
                            None => {
                                w.sound_ends()?;
                                ears = None;
                            }
                        }
                    }
                    w.picture(n)?;
                }
                Out::Gif(g) if used => g.add(((b - want).min(GIF_EVERY)).max(1) as u16)?,
                Out::Gif(_) => {}
            }
            n += 1;
            if n.is_multiple_of(5) && !progress(n as f64 / all as f64) {
                return Err(Trouble::Stopped);
            }
        }
        place = Some(b);
    }
    match out {
        Out::Mp4(w) => w.finish(n)?,
        Out::Gif(g) => g.finish()?,
    }
    progress(1.0);
    Ok(())
}

/// From silence to full.
fn soften<'a>(piece: impl Iterator<Item = &'a mut Sample>) {
    for (i, s) in piece.take(SOFT).enumerate() {
        let k = i as f32 / SOFT as f32;
        *s = [s[0] * k, s[1] * k];
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_remains() {
        assert_eq!(kept(100, &[], None), [(0, 100)]);
        assert_eq!(kept(100, &[(90, 100), (0, 10), (40, 50), (45, 60)], None), [(10, 40), (60, 90)]);
        assert_eq!(kept(100, &[(40, 50)], Some((45, 70))), [(50, 70)]);
        assert_eq!(kept(100, &[(40, 50)], Some((20, 45))), [(20, 40)]);
        assert_eq!(kept(100, &[(0, 100)], None), []);
        assert_eq!(kept(100, &[(200, 300)], Some((20, 999))), [(20, 100)]);
    }

    #[test]
    fn joints_are_soft() {
        let mut p = vec![[1.0; 2]; 1600];
        soften(p.iter_mut());
        assert_eq!((p[0][0], p[120][0], p[240][0], p[1599][0]), (0.0, 0.5, 1.0, 1.0));
    }
}

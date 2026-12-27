//! What was drawn on a video in the cutter, laid on its pictures one by one while it is saved.
//!
//! The interface draws every drawing twice, on black and on white (`app/src/cutter/layers.ts`). From the two it can be told
//! what it does to any colour under it, whatever it is made of: a line, a shadow, or a highlighter that multiplies. Blurring
//! and mosaic depend on the picture itself, so those are made here.

use capture_screen::Picture;

use crate::pixels::Shot;
use crate::{Said, Trouble};

#[derive(Clone, Debug)]
pub enum What {
    Blur,
    Mosaic,
    /// A PNG twice as high as the place: above on black, below on white.
    Drawn(Vec<u8>),
}

/// One thing over the video, in the pixels of the recording.
#[derive(Clone, Debug)]
pub struct Over {
    /// The first picture of the recording that it is on, and the one after the last.
    pub from: u64,
    pub to: u64,
    /// It hides something: it stays as long as a picture is seen that it belongs to, even if the recording lacks the next one.
    pub hides: bool,
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
    /// Blur and mosaic: the size of a block.
    pub block: f64,
    pub what: What,
}

impl Over {
    pub fn meets(&self, keep: &[(u64, u64)]) -> bool {
        keep.iter().any(|&(a, b)| self.from < b && self.to > a)
    }
}

pub struct Painter<'a> {
    overs: Vec<&'a Over>,
    /// The drawn ones as pixels, while they are needed.
    open: Vec<Option<Picture>>,
    w: usize,
    h: usize,
    /// The last picture of the recording as it was, which one it is, and with what is over it.
    was: Vec<u8>,
    number: u64,
    now: Vec<u8>,
    fresh: bool,
    on: Vec<usize>,
}

impl<'a> Painter<'a> {
    /// `None`: there is nothing to paint on what is kept.
    pub fn new(overs: &'a [Over], keep: &[(u64, u64)], w: u32, h: u32) -> Said<Option<Self>> {
        let overs: Vec<&Over> = overs.iter().filter(|o| o.meets(keep)).collect();
        if overs.is_empty() {
            return Ok(None);
        }
        let fits = |a: u32, n: u32, all: u32| n > 0 && a.checked_add(n).is_some_and(|b| b <= all);
        if !overs.iter().all(|o| fits(o.x, o.w, w) && fits(o.y, o.h, h) && o.block.is_finite()) {
            return Err(Trouble::failed("a drawing is outside of the picture"));
        }
        let open = overs.iter().map(|_| None).collect();
        Ok(Some(Self { overs, open, w: w as usize, h: h as usize, was: Vec::new(), number: 0, now: Vec::new(), fresh: false, on: Vec::new() }))
    }

    /// The next picture of the recording.
    pub fn see(&mut self, number: u64, shot: &Shot) -> Said<()> {
        if (shot.w, shot.h) != (self.w, self.h) {
            return Err(Trouble::failed("the size of the pictures has changed"));
        }
        self.was.clear();
        for y in 0..self.h {
            self.was.extend_from_slice(&shot.data[y * shot.stride..][..self.w * 4]);
        }
        self.number = number;
        self.fresh = true;
        Ok(())
    }

    /// The picture for the place `want`, or `None` if it is the same as the one before.
    pub fn paint(&mut self, want: u64) -> Said<Option<Shot<'_>>> {
        let on: Vec<usize> = (0..self.overs.len())
            .filter(|&i| {
                let o = self.overs[i];
                let at = |n: u64| n >= o.from && n < o.to;
                at(want) || (o.hides && at(self.number))
            })
            .collect();
        if self.was.is_empty() || (!self.fresh && on == self.on) {
            return Ok(None);
        }
        self.fresh = false;
        self.on = on;
        self.now.clear();
        self.now.extend_from_slice(&self.was);
        for (i, o) in self.overs.iter().enumerate() {
            if !self.on.contains(&i) {
                self.open[i] = None;
                continue;
            }
            match &o.what {
                What::Drawn(png) => {
                    if self.open[i].is_none() {
                        let p = Picture::from_png(png).filter(|p| p.w == o.w && p.h == o.h * 2);
                        self.open[i] = Some(p.ok_or_else(|| Trouble::failed("a drawing can't be read"))?);
                    }
                    if let Some(p) = &self.open[i] {
                        lay(&mut self.now, self.w, o, p);
                    }
                }
                What::Blur => veil(&self.was, &mut self.now, self.w, o, false),
                What::Mosaic => veil(&self.was, &mut self.now, self.w, o, true),
            }
        }
        Ok(Some(Shot { w: self.w, h: self.h, stride: self.w * 4, data: &self.now }))
    }
}

/// What was black became `a`, what was white became `b`: everything else is between the two in the same proportion.
fn lay(to: &mut [u8], w: usize, o: &Over, p: &Picture) {
    let (left, top, wide, high) = (o.x as usize, o.y as usize, o.w as usize, o.h as usize);
    let (black, white) = p.data.split_at(wide * high * 4);
    for y in 0..high {
        let row = &mut to[((top + y) * w + left) * 4..][..wide * 4];
        for ((t, a), b) in row.chunks_exact_mut(4).zip(black[y * wide * 4..].chunks_exact(4)).zip(white[y * wide * 4..].chunks_exact(4)) {
            if a[..3] == [0; 3] && b[..3] == [255; 3] {
                continue;
            }
            for c in 0..3 {
                // The picture has red first, the video blue.
                let (a, b) = (u32::from(a[2 - c]), u32::from(b[2 - c]));
                t[c] = (a + (u32::from(t[c]) * b.saturating_sub(a) + 127) / 255).min(255) as u8;
            }
        }
    }
}

/// Only the average of every block gets into the new picture, so what was there is not in it.
fn veil(from: &[u8], to: &mut [u8], w: usize, o: &Over, mosaic: bool) {
    let (left, top, wide, high) = (o.x as usize, o.y as usize, o.w as usize, o.h as usize);
    let count = |n: usize| ((n as f64 / o.block.max(2.0)).ceil() as usize).clamp(1, n);
    let (nx, ny) = (count(wide), count(high));
    let edge = |i: usize, n: usize, all: usize| i * all / n;
    let mut few = Vec::with_capacity(nx * ny);
    for j in 0..ny {
        for i in 0..nx {
            let (x0, x1, y0, y1) = (edge(i, nx, wide), edge(i + 1, nx, wide), edge(j, ny, high), edge(j + 1, ny, high));
            let mut sum = [0u64; 3];
            for y in y0..y1 {
                for p in from[((top + y) * w + left + x0) * 4..][..(x1 - x0) * 4].chunks_exact(4) {
                    for c in 0..3 {
                        sum[c] += u64::from(p[c]);
                    }
                }
            }
            let n = ((x1 - x0) * (y1 - y0)) as f32;
            few.push(sum.map(|s| s as f32 / n));
        }
    }
    // For every row and column: the two blocks it is between, and how near it is to the second.
    let between = |n: usize, all: usize| -> Vec<(usize, usize, f32)> {
        (0..all)
            .map(|v| {
                let at = ((v as f32 + 0.5) * n as f32 / all as f32 - 0.5).clamp(0.0, (n - 1) as f32);
                if mosaic {
                    let i = (0..n).position(|i| v < edge(i + 1, n, all)).unwrap_or(n - 1);
                    return (i, i, 0.0);
                }
                (at as usize, (at as usize + 1).min(n - 1), at.fract())
            })
            .collect()
    };
    let (columns, rows) = (between(nx, wide), between(ny, high));
    for (y, &(j0, j1, v)) in rows.iter().enumerate() {
        let row = &mut to[((top + y) * w + left) * 4..][..wide * 4];
        for (p, &(i0, i1, u)) in row.chunks_exact_mut(4).zip(&columns) {
            for c in 0..3 {
                let mix = |j: usize| few[j * nx + i0][c] * (1.0 - u) + few[j * nx + i1][c] * u;
                p[c] = (mix(j0) * (1.0 - v) + mix(j1) * v).round() as u8;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const W: usize = 8;
    const H: usize = 4;

    fn over(from: u64, to: u64, what: What) -> Over {
        Over { from, to, hides: false, x: 2, y: 1, w: 4, h: 2, block: 2.0, what }
    }
    /// The same colour all over, on black and on white.
    fn drawn(black: [u8; 3], white: [u8; 3]) -> What {
        let row = |c: [u8; 3]| [c[0], c[1], c[2], 255].repeat(4 * 2);
        What::Drawn(Picture { w: 4, h: 4, data: [row(black), row(white)].concat() }.png())
    }
    fn at(s: &Shot, x: usize, y: usize) -> [u8; 3] {
        let p = &s.data[y * s.stride + x * 4..];
        [p[0], p[1], p[2]]
    }

    #[test]
    fn laid_on_the_picture() {
        // Full red, half black, and a yellow that multiplies; the video has blue first.
        let overs = [over(1, 2, drawn([255, 0, 0], [255, 0, 0])), over(2, 3, drawn([0; 3], [128; 3])), over(3, 4, drawn([0; 3], [255, 255, 0]))];
        let mut p = Painter::new(&overs, &[(0, 9)], W as u32, H as u32).unwrap().unwrap();
        let data = [200, 100, 50, 255].repeat(W * H);
        p.see(0, &Shot { w: W, h: H, stride: W * 4, data: &data }).unwrap();
        for (n, inside) in [(0, [200, 100, 50]), (1, [0, 0, 255]), (2, [100, 50, 25]), (3, [0, 100, 50]), (4, [200, 100, 50])] {
            let s = p.paint(n).unwrap().expect("it has changed");
            assert_eq!((at(&s, 2, 1), at(&s, 5, 2)), (inside, inside), "picture {n}");
            for (x, y) in [(1, 1), (6, 1), (2, 0), (2, 3)] {
                assert_eq!(at(&s, x, y), [200, 100, 50], "beside it");
            }
        }
        assert!(p.paint(5).unwrap().is_none(), "nothing has changed");
    }

    #[test]
    fn only_the_average_is_left() {
        // Every second column is white.
        let data: Vec<u8> = (0..W * H).flat_map(|i| [[0, 0, 0, 255], [255; 4]][i % 2]).collect();
        for what in [What::Mosaic, What::Blur] {
            let overs = [over(0, 5, what)];
            let mut p = Painter::new(&overs, &[(0, 9)], W as u32, H as u32).unwrap().unwrap();
            p.see(0, &Shot { w: W, h: H, stride: W * 4, data: &data }).unwrap();
            let s = p.paint(0).unwrap().unwrap();
            for y in 1..3 {
                for x in 2..6 {
                    assert_eq!(at(&s, x, y), [128; 3]);
                }
            }
            assert_eq!((at(&s, 1, 1), at(&s, 6, 1)), ([255; 3], [0; 3]));
        }
    }

    #[test]
    fn what_hides_stays_with_its_picture() {
        let red = || drawn([255, 0, 0], [255, 0, 0]);
        let data = [9, 9, 9, 255].repeat(W * H);
        for hides in [false, true] {
            let overs = [Over { hides, ..over(0, 3, red()) }];
            let mut p = Painter::new(&overs, &[(0, 9)], W as u32, H as u32).unwrap().unwrap();
            // Picture 3 is missing from the recording, so 2 is seen in its place.
            p.see(2, &Shot { w: W, h: H, stride: W * 4, data: &data }).unwrap();
            assert_eq!(at(&p.paint(2).unwrap().unwrap(), 3, 1), [0, 0, 255]);
            assert_eq!(p.paint(3).unwrap().map(|s| at(&s, 3, 1)), (!hides).then_some([9; 3]));
        }
    }

    #[test]
    fn nothing_to_do_and_nothing_wrong() {
        let overs = [over(3, 6, What::Blur)];
        assert!(Painter::new(&overs, &[(0, 3), (6, 9)], 8, 4).unwrap().is_none());
        assert!(Painter::new(&overs, &[(0, 4)], 8, 4).unwrap().is_some());
        assert!(Painter::new(&overs, &[(0, 4)], 5, 4).is_err(), "it hangs over the edge");
        let overs = [over(0, 6, What::Drawn(vec![1, 2, 3]))];
        let mut p = Painter::new(&overs, &[(0, 4)], 8, 4).unwrap().unwrap();
        p.see(0, &Shot { w: W, h: H, stride: W * 4, data: &[0; W * H * 4] }).unwrap();
        assert!(p.paint(0).is_err());
    }
}

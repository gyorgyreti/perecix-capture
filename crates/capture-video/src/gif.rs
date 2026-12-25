//! GIF: only what has changed since the picture before is written, each time with its own at most 255 colours.

use std::fs::File;
use std::io::BufWriter;
use std::path::Path;

use gif::{DisposalMethod, Encoder, Frame, Repeat};

use crate::pixels::Sheet;
use crate::{Said, Trouble, FPS};

/// A colour that differs less than this from the one before is the same: the encoder of the video makes such noise.
const SAME: u8 = 7;
/// Stands for "as it was".
const AS_BEFORE: u8 = 0;

pub struct Gif {
    out: Encoder<BufWriter<File>>,
    w: usize,
    h: usize,
    now: Vec<u8>,
    /// What is on the screen after the last one, before its colours were made fewer.
    shown: Vec<u8>,
    /// Written when it is known how long it stays.
    waiting: Option<Frame<'static>>,
    /// Hundredths of a second, and what was lost by rounding.
    stays: u32,
}

fn trouble(e: gif::EncodingError) -> Trouble {
    match e {
        gif::EncodingError::Io(e) => e.into(),
        e => Trouble::Failed(e.to_string()),
    }
}

impl Gif {
    pub fn create(file: &Path, w: u32, h: u32) -> Said<Self> {
        let f = BufWriter::new(File::create(file)?);
        let mut out = Encoder::new(f, w as u16, h as u16, &[]).map_err(trouble)?;
        out.set_repeat(Repeat::Infinite).map_err(trouble)?;
        let (w, h) = (w as usize, h as usize);
        Ok(Self { out, w, h, now: vec![0; w * h * 4], shown: Vec::new(), waiting: None, stays: 0 })
    }

    pub fn draw(&mut self, f: &mut dyn FnMut(&mut Sheet)) {
        f(&mut Sheet { w: self.w, h: self.h, stride: self.w * 4, data: &mut self.now });
    }

    /// Adds what was drawn, for as long as this many pictures of the video.
    pub fn add(&mut self, pictures: u16) -> Said<()> {
        if let Some(f) = self.changed() {
            self.write()?;
            self.waiting = Some(f);
        }
        self.stays += u32::from(pictures);
        Ok(())
    }

    fn write(&mut self) -> Said<()> {
        if let Some(mut f) = self.waiting.take() {
            f.delay = (self.stays * 100 / FPS).clamp(2, 65_535) as u16;
            self.out.write_frame(&f).map_err(trouble)?;
            self.stays = 0;
        }
        Ok(())
    }

    pub fn finish(mut self) -> Said<()> {
        self.write()?;
        // The last bytes and the disk's answer.
        let f = self.out.into_inner().map_err(trouble)?;
        f.into_inner().map_err(|e| Trouble::from(e.into_error()))?.sync_all()?;
        Ok(())
    }

    /// The part that is not as before.
    fn changed(&mut self) -> Option<Frame<'static>> {
        let (w, h) = (self.w, self.h);
        let first = self.shown.is_empty();
        if first {
            self.shown = self.now.clone();
        }
        let differs = |a: &[u8], b: &[u8]| first || (0..3).any(|c| a[c].abs_diff(b[c]) > SAME);
        let (mut x0, mut y0, mut x1, mut y1) = (w, h, 0, 0);
        for y in 0..h {
            let row = y * w * 4..(y + 1) * w * 4;
            for (x, (a, b)) in self.now[row.clone()].chunks_exact(4).zip(self.shown[row].chunks_exact(4)).enumerate() {
                if differs(a, b) {
                    (x0, y0, x1, y1) = (x0.min(x), y0.min(y), x1.max(x + 1), y1.max(y + 1));
                }
            }
        }
        if x0 >= x1 {
            return None;
        }
        let mut colors = Colors::default();
        let mut new = vec![false; (x1 - x0) * (y1 - y0)];
        for (y, new) in (y0..y1).zip(new.chunks_exact_mut(x1 - x0)) {
            for (x, new) in (x0..x1).zip(new) {
                let i = (y * w + x) * 4;
                *new = differs(&self.now[i..i + 4], &self.shown[i..i + 4]);
                if *new {
                    colors.count(&self.now[i..i + 4]);
                }
            }
        }
        let (palette, of) = colors.choose();
        let mut buffer = Vec::with_capacity(new.len());
        for (y, new) in (y0..y1).zip(new.chunks_exact(x1 - x0)) {
            for (x, new) in (x0..x1).zip(new) {
                let i = (y * w + x) * 4;
                if *new {
                    let p = <[u8; 4]>::try_from(&self.now[i..i + 4]).unwrap_or_default();
                    buffer.push(of[Colors::cell(&p)]);
                    self.shown[i..i + 4].copy_from_slice(&p);
                } else {
                    buffer.push(AS_BEFORE);
                }
            }
        }
        Some(Frame {
            left: x0 as u16,
            top: y0 as u16,
            width: (x1 - x0) as u16,
            height: (y1 - y0) as u16,
            dispose: DisposalMethod::Keep,
            transparent: Some(AS_BEFORE),
            palette: Some(palette),
            buffer: buffer.into(),
            ..Frame::default()
        })
    }
}

/// How many of each colour there are, with 5 bits for each of red and blue and 6 for green.
struct Colors {
    cells: Vec<[u32; 4]>,
}

impl Default for Colors {
    fn default() -> Self {
        Self { cells: vec![[0; 4]; 1 << 16] }
    }
}

impl Colors {
    /// Of a pixel in blue, green, red.
    fn cell(p: &[u8]) -> usize {
        usize::from(p[2] >> 3) << 11 | usize::from(p[1] >> 2) << 5 | usize::from(p[0] >> 3)
    }
    fn count(&mut self, p: &[u8]) {
        let c = &mut self.cells[Self::cell(p)];
        c[0] += u32::from(p[2]);
        c[1] += u32::from(p[1]);
        c[2] += u32::from(p[0]);
        c[3] += 1;
    }

    /// The colours to use, and which one belongs to each cell. The one before all of them is not used by any.
    fn choose(self) -> (Vec<u8>, Vec<u8>) {
        struct One {
            cell: usize,
            rgb: [f64; 3],
            n: f64,
        }
        let mut ones: Vec<One> = self
            .cells
            .iter()
            .enumerate()
            .filter(|(_, c)| c[3] > 0)
            .map(|(cell, c)| One { cell, rgb: [0, 1, 2].map(|i| f64::from(c[i]) / f64::from(c[3])), n: f64::from(c[3]) })
            .collect();
        // The group whose colours differ the most is cut into two, until there are enough.
        struct Group {
            from: usize,
            to: usize,
            axis: usize,
            spread: f64,
        }
        let group = |ones: &[One], from: usize, to: usize| {
            let part = &ones[from..to];
            let n: f64 = part.iter().map(|o| o.n).sum();
            let of = |axis: usize| {
                let mean = part.iter().map(|o| o.rgb[axis] * o.n).sum::<f64>() / n;
                part.iter().map(|o| (o.rgb[axis] - mean).powi(2) * o.n.sqrt()).sum::<f64>()
            };
            let (axis, spread) = (0..3).map(|a| (a, of(a))).max_by(|a, b| a.1.total_cmp(&b.1)).unwrap_or((0, 0.0));
            Group { from, to, axis, spread }
        };
        let mut groups = vec![group(&ones, 0, ones.len())];
        while groups.len() < 255 {
            let Some(i) = (0..groups.len()).filter(|&i| groups[i].to - groups[i].from > 1).max_by(|&a, &b| groups[a].spread.total_cmp(&groups[b].spread)) else { break };
            let g = groups.swap_remove(i);
            let part = &mut ones[g.from..g.to];
            part.sort_by(|a, b| a.rgb[g.axis].total_cmp(&b.rgb[g.axis]));
            let n: f64 = part.iter().map(|o| o.n.sqrt()).sum();
            let mean = part.iter().map(|o| o.rgb[g.axis] * o.n.sqrt()).sum::<f64>() / n;
            let mid = g.from + part.partition_point(|o| o.rgb[g.axis] <= mean).clamp(1, part.len() - 1);
            groups.extend([group(&ones, g.from, mid), group(&ones, mid, g.to)]);
        }
        let (mut palette, mut of) = (vec![0; 3], vec![AS_BEFORE; 1 << 16]);
        for (i, g) in groups.iter().enumerate() {
            let part = &ones[g.from..g.to];
            let n: f64 = part.iter().map(|o| o.n).sum();
            palette.extend([0, 1, 2].map(|a| (part.iter().map(|o| o.rgb[a] * o.n).sum::<f64>() / n).round() as u8));
            for o in part {
                of[o.cell] = i as u8 + 1;
            }
        }
        (palette, of)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn draw(g: &mut Gif, f: impl Fn(usize, usize) -> [u8; 3]) {
        g.draw(&mut |s| {
            for y in 0..s.h {
                for x in 0..s.w {
                    let [r, gr, b] = f(x, y);
                    s.data[(y * s.w + x) * 4..][..4].copy_from_slice(&[b, gr, r, 255]);
                }
            }
        });
    }

    #[test]
    fn only_the_changes_are_written() {
        let file = std::env::temp_dir().join(format!("capture-video-{}.gif", std::process::id()));
        let mut g = Gif::create(&file, 40, 20).unwrap();
        let ground = |x: usize, y: usize| [x as u8 * 6, y as u8 * 12, 40];
        draw(&mut g, ground);
        g.add(3).unwrap();
        // The noise of the encoder is not a change.
        draw(&mut g, |x, y| ground(x, y).map(|c| c + 3));
        g.add(3).unwrap();
        draw(&mut g, |x, y| if (10..14).contains(&x) && y < 5 { [255, 0, 0] } else { ground(x, y) });
        g.add(3).unwrap();
        draw(&mut g, ground);
        g.add(1).unwrap();
        g.finish().unwrap();

        let mut d = gif::DecodeOptions::new();
        d.set_color_output(gif::ColorOutput::RGBA);
        let mut r = d.read_info(File::open(&file).unwrap()).unwrap();
        let mut got = Vec::new();
        while let Some(f) = r.read_next_frame().unwrap() {
            got.push(((f.left, f.top, f.width, f.height), f.delay, f.buffer.to_vec()));
        }
        let _ = std::fs::remove_file(&file);
        assert_eq!(got.iter().map(|g| (g.0, g.1)).collect::<Vec<_>>(), [((0, 0, 40, 20), 20), ((10, 0, 4, 5), 10), ((10, 0, 4, 5), 3)]);
        assert_eq!(got[1].2[..4], [255, 0, 0, 255]);
        // 800 different colours became 255, still near to what they were.
        for (i, p) in got[0].2.chunks_exact(4).enumerate() {
            let want = ground(i % 40, i / 40);
            assert!((0..3).all(|c| p[c].abs_diff(want[c]) < 24) && p[3] == 255, "{i}: {p:?} {want:?}");
        }
    }
}

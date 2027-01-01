//! Pictures of the screens and the windows. The systems' own calls are in `mac.rs` and `win.rs`; `sample.rs` gives
//! pictures from files instead, for tests: those must never use anybody's real screen.
//!
//! Places are in the system's own units: points on a Mac, pixels on Windows. `Monitor::scale` tells how many pixels of
//! the picture one unit is.

use serde::{Deserialize, Serialize};

#[cfg(target_os = "macos")]
mod mac;
#[cfg(target_os = "macos")]
use mac as system;
#[cfg(windows)]
mod win;
#[cfg(windows)]
use win as system;
#[cfg(not(any(windows, target_os = "macos")))]
mod none;
#[cfg(not(any(windows, target_os = "macos")))]
use none as system;
mod sample;

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Rect {
    pub fn meet(&self, o: &Rect) -> Option<Rect> {
        let (x, y) = (self.x.max(o.x), self.y.max(o.y));
        let (w, h) = ((self.x + self.w).min(o.x + o.w) - x, (self.y + self.h).min(o.y + o.h) - y);
        (w > 0.0 && h > 0.0).then_some(Rect { x, y, w, h })
    }
    pub fn has(&self, x: f64, y: f64) -> bool {
        x >= self.x && y >= self.y && x < self.x + self.w && y < self.y + self.h
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Monitor {
    pub id: u32,
    pub rect: Rect,
    /// Pixels in one unit of `rect`.
    pub scale: f64,
    /// Pixels in one point of the interface: how large a letter is meant to be there.
    pub zoom: f64,
    pub main: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Window {
    pub id: u64,
    pub rect: Rect,
    pub app: String,
    pub title: String,
}

/// RGBA pixels, not premultiplied.
#[derive(Clone, Debug, PartialEq)]
pub struct Picture {
    pub w: u32,
    pub h: u32,
    pub data: Vec<u8>,
}

impl Picture {
    /// A part of it, in pixels; what hangs over the edge is left out.
    pub fn part(&self, x: f64, y: f64, w: f64, h: f64) -> Option<Picture> {
        let clamp = |v: f64, most: u32| v.round().clamp(0.0, f64::from(most)) as u32;
        let (x0, y0, x1, y1) = (clamp(x, self.w), clamp(y, self.h), clamp(x + w, self.w), clamp(y + h, self.h));
        if x1 <= x0 || y1 <= y0 {
            return None;
        }
        let mut data = Vec::with_capacity(((x1 - x0) * (y1 - y0) * 4) as usize);
        for row in y0..y1 {
            let at = |x: u32| ((row * self.w + x) * 4) as usize;
            data.extend_from_slice(&self.data[at(x0)..at(x1)]);
        }
        Some(Picture { w: x1 - x0, h: y1 - y0, data })
    }

    /// Smaller by averaging, at most `most` pixels wide and high.
    pub fn small(&self, most: u32) -> Picture {
        let k = (f64::from(self.w.max(self.h)) / f64::from(most)).max(1.0);
        let (w, h) = (((f64::from(self.w) / k).round() as u32).max(1), ((f64::from(self.h) / k).round() as u32).max(1));
        let span = |i: u32, n: u32, all: u32| {
            let a = u64::from(i) * u64::from(all) / u64::from(n);
            (a as u32, ((u64::from(i + 1) * u64::from(all) / u64::from(n)).max(a + 1) as u32).min(all))
        };
        let mut data = Vec::with_capacity((w * h * 4) as usize);
        for y in 0..h {
            let (y0, y1) = span(y, h, self.h);
            for x in 0..w {
                let (x0, x1) = span(x, w, self.w);
                let (mut sum, mut alpha) = ([0u32; 3], 0u32);
                for sy in y0..y1 {
                    let row = (sy * self.w) as usize * 4;
                    for p in self.data[row + x0 as usize * 4..row + x1 as usize * 4].chunks_exact(4) {
                        let a = u32::from(p[3]);
                        alpha += a;
                        for c in 0..3 {
                            sum[c] += u32::from(p[c]) * a;
                        }
                    }
                }
                let n = (x1 - x0) * (y1 - y0);
                data.extend(sum.map(|c| c.checked_div(alpha).unwrap_or(0) as u8));
                data.push((alpha / n) as u8);
            }
        }
        Picture { w, h, data }
    }

    pub fn png(&self) -> Vec<u8> {
        // Without the fourth channel it is smaller, and screens have no transparent parts.
        let solid = self.data.chunks_exact(4).all(|p| p[3] == 255);
        let mut out = Vec::new();
        let mut enc = png::Encoder::new(&mut out, self.w, self.h);
        enc.set_color(if solid { png::ColorType::Rgb } else { png::ColorType::Rgba });
        enc.set_source_srgb(png::SrgbRenderingIntent::Perceptual);
        enc.set_compression(png::Compression::Fast);
        let rgb: Vec<u8>;
        let data = if solid {
            rgb = self.data.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect();
            &rgb
        } else {
            &self.data
        };
        enc.write_header().and_then(|mut w| w.write_image_data(data)).expect("writing into memory");
        out
    }

    pub fn from_png(bytes: &[u8]) -> Option<Picture> {
        let mut dec = png::Decoder::new(std::io::Cursor::new(bytes));
        dec.set_transformations(png::Transformations::normalize_to_color8() | png::Transformations::ALPHA);
        let mut r = dec.read_info().ok()?;
        let mut buf = vec![0; r.output_buffer_size()?];
        let info = r.next_frame(&mut buf).ok()?;
        buf.truncate(info.buffer_size());
        let data = match info.color_type {
            png::ColorType::Rgba => buf,
            png::ColorType::GrayscaleAlpha => buf.chunks_exact(2).flat_map(|p| [p[0], p[0], p[0], p[1]]).collect(),
            _ => return None,
        };
        Some(Picture { w: info.width, h: info.height, data })
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Trouble {
    /// The Mac does not let the app see the screen.
    NoPermission,
    Failed(&'static str),
}

/// Whether the pictures come from files, for a test.
pub fn testing() -> bool {
    sample::get().is_some()
}

/// What the system can record, for `capture-video`.
#[cfg(target_os = "macos")]
pub use mac::content;

pub fn monitors() -> Vec<Monitor> {
    sample::get().map_or_else(system::monitors, |s| s.monitors())
}

/// The windows on the screens, the front one first. Of this program's own ones only `main`.
pub fn windows(main: Option<u64>) -> Vec<Window> {
    sample::get().map_or_else(|| system::windows(main), |s| s.windows())
}

/// The picture of a whole screen. `hide`: the windows that must not be on it (the Mac's window numbers).
pub fn monitor(m: &Monitor, hide: &[u32]) -> Result<Picture, Trouble> {
    match sample::get() {
        Some(s) => s.monitor(m),
        None => system::monitor(m, hide),
    }
}

/// The picture of one window, also of the parts that others cover.
pub fn window(w: &Window) -> Result<Picture, Trouble> {
    match sample::get() {
        Some(s) => s.window(w),
        None => system::window(w),
    }
}

/// The program in front and its window's title.
pub fn in_front() -> (String, String) {
    match sample::get() {
        Some(s) => s.windows().first().map(|w| (w.app.clone(), w.title.clone())).unwrap_or_default(),
        None => system::in_front(),
    }
}

/// The app whose notes can be left out of the pictures.
const NOTES: &str = "Perecix Notes";

/// Whether Perecix Notes is on this computer.
pub fn notes_installed() -> bool {
    sample::get().map_or_else(system::notes_installed, |s| s.notes())
}

/// What Perecix Notes keeps on the screen besides its ordinary window: the notes, and its tab at the edge.
pub fn notes() -> Vec<u64> {
    match sample::get() {
        Some(s) => s.windows().iter().filter(|w| w.app == NOTES).map(|w| w.id).collect(),
        None => system::notes(),
    }
}

/// Windows of other programs that are not seen while this is kept. On a Mac nothing has to be done: `monitor` leaves
/// them out, although they stay on the screen.
pub struct Hidden(#[allow(dead_code)] Vec<u64>);

pub fn hide(windows: Vec<u64>) -> Hidden {
    #[cfg(windows)]
    win::set_shown(&windows, false);
    Hidden(windows)
}

#[cfg(windows)]
impl Drop for Hidden {
    fn drop(&mut self) {
        win::set_shown(&self.0, true);
    }
}

pub fn allowed() -> bool {
    sample::get().is_some() || system::allowed()
}

/// Makes the system ask the user, if it has not asked yet.
pub fn ask() {
    if sample::get().is_none() {
        system::ask();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn picture() -> Picture {
        Picture { w: 4, h: 3, data: (0..48).map(|i| if i % 4 == 3 { 255 } else { i }).collect() }
    }

    #[test]
    fn a_part_keeps_inside() {
        let p = picture();
        let q = p.part(1.0, 1.0, 2.0, 1.0).unwrap();
        assert_eq!((q.w, q.h, q.data), (2, 1, vec![20, 21, 22, 255, 24, 25, 26, 255]));
        assert_eq!(p.part(-5.0, -5.0, 100.0, 100.0).unwrap(), p);
        assert_eq!(p.part(4.0, 0.0, 5.0, 5.0), None);
    }

    #[test]
    fn png_there_and_back() {
        let mut p = picture();
        assert_eq!(Picture::from_png(&p.png()).unwrap(), p);
        p.data[3] = 10;
        assert_eq!(Picture::from_png(&p.png()).unwrap(), p);
        assert!(Picture::from_png(b"no").is_none());
    }

    #[test]
    fn smaller_is_the_average() {
        let p = Picture { w: 2, h: 2, data: vec![0, 0, 0, 255, 100, 0, 0, 255, 200, 0, 0, 255, 100, 0, 0, 255] };
        assert_eq!(p.small(1).data, [100, 0, 0, 255]);
        assert_eq!(p.small(9), p);
        let wide = Picture { w: 1000, h: 1, data: vec![255; 4000] }.small(100);
        assert_eq!((wide.w, wide.h, wide.data[0]), (100, 1, 255));
    }

    #[test]
    fn rects_meet() {
        let r = |x, y, w, h| Rect { x, y, w, h };
        assert_eq!(r(0., 0., 10., 10.).meet(&r(5., 5., 10., 10.)), Some(r(5., 5., 5., 5.)));
        assert_eq!(r(0., 0., 10., 10.).meet(&r(10., 0., 5., 5.)), None);
    }
}

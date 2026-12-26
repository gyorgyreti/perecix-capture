//! Pixels: blue, green, red, one unused, as both systems give them.

use capture_screen::Picture;

/// One picture of the screen or of a recording.
pub struct Shot<'a> {
    pub w: usize,
    pub h: usize,
    /// Bytes from one row to the next.
    pub stride: usize,
    pub data: &'a [u8],
}

/// Where a picture is drawn.
pub struct Sheet<'a> {
    pub w: usize,
    pub h: usize,
    pub stride: usize,
    pub data: &'a mut [u8],
}

/// The largest that every H.264 encoder takes is 4096 x 2304, lying or standing, and the smallest is 64 x 64; both sides have
/// to be even.
pub fn fitting(w: f64, h: f64) -> (u32, u32) {
    let (long, short) = (w.max(h).max(1.0), w.min(h).max(1.0));
    let k = (4096.0 / long).min(2304.0 / short).min(1.0);
    let even = |v: f64| ((v * k / 2.0 + 0.01).floor() as u32 * 2).max(64);
    (even(w), even(h))
}

/// Draws it on the whole sheet if the shapes are the same, otherwise into the middle, with black around it.
pub fn put(from: &Shot, to: &mut Sheet) {
    // The last row or column of an odd size is left out.
    if from.w / 2 == to.w / 2 && from.h / 2 == to.h / 2 {
        for y in 0..to.h {
            let row = &from.data[y * from.stride..][..to.w * 4];
            to.data[y * to.stride..][..to.w * 4].copy_from_slice(row);
        }
        return;
    }
    let k = (to.w as f64 / from.w as f64).min(to.h as f64 / from.h as f64).min(1.0);
    let size = |v: usize, most: usize| ((v as f64 * k).round() as usize).clamp(1, most);
    let (w, h) = (size(from.w, to.w), size(from.h, to.h));
    let (x0, y0) = ((to.w - w) / 2, (to.h - h) / 2);
    if (w, h) != (to.w, to.h) {
        to.data.fill(0);
    }
    // Every new pixel is the average of what it covers.
    let span = |i: usize, n: usize, all: usize| (i * all / n, ((i + 1) * all).div_ceil(n).min(all));
    let columns: Vec<(usize, usize)> = (0..w).map(|x| span(x, w, from.w)).collect();
    let mut sums = vec![[0u32; 3]; w];
    for y in 0..h {
        let (a, b) = span(y, h, from.h);
        sums.fill([0; 3]);
        for sy in a..b {
            let row = &from.data[sy * from.stride..][..from.w * 4];
            for (s, &(l, r)) in sums.iter_mut().zip(&columns) {
                for p in row[l * 4..r * 4].chunks_exact(4) {
                    s[0] += u32::from(p[0]);
                    s[1] += u32::from(p[1]);
                    s[2] += u32::from(p[2]);
                }
            }
        }
        let out = &mut to.data[(y0 + y) * to.stride + x0 * 4..][..w * 4];
        for ((o, s), &(l, r)) in out.chunks_exact_mut(4).zip(&sums).zip(&columns) {
            let n = ((r - l) * (b - a)) as u32;
            o.copy_from_slice(&[((s[0] + n / 2) / n) as u8, ((s[1] + n / 2) / n) as u8, ((s[2] + n / 2) / n) as u8, 255]);
        }
    }
}

/// The mark of a click: a yellow ring with a lighter inside, `strength` 0 to 1.
pub fn ring(to: &mut Sheet, x: f64, y: f64, r: f64, strength: f64) {
    const COLOR: [f64; 3] = [1.0, 179.0, 245.0];
    let line = r * 0.12;
    let side = |c: f64, most: usize| ((c - r - 1.0).max(0.0) as usize, ((c + r + 2.0).max(0.0) as usize).min(most));
    let ((x0, x1), (y0, y1)) = (side(x, to.w), side(y, to.h));
    for py in y0..y1 {
        for px in x0..x1 {
            let d = (px as f64 + 0.5 - x).hypot(py as f64 + 0.5 - y);
            // Soft edges, one pixel wide.
            let within = |edge: f64| (edge - d + 0.5).clamp(0.0, 1.0);
            let a = (within(r) - within(r - line) + within(r - line) * 0.35) * strength;
            if a > 0.0 {
                let p = &mut to.data[py * to.stride + px * 4..][..3];
                for (c, new) in p.iter_mut().zip(COLOR) {
                    *c = (f64::from(*c) * (1.0 - a) + new * a).round() as u8;
                }
            }
        }
    }
}

pub fn to_picture(s: &Shot) -> Picture {
    let mut data = Vec::with_capacity(s.w * s.h * 4);
    for y in 0..s.h {
        data.extend(s.data[y * s.stride..][..s.w * 4].chunks_exact(4).flat_map(|p| [p[2], p[1], p[0], 255]));
    }
    Picture { w: s.w as u32, h: s.h as u32, data }
}

/// The encoders of Windows want the brightness of every pixel first, then two colours for every four (NV12, BT.709).
#[cfg_attr(not(windows), allow(dead_code))]
pub fn to_nv12(from: &Shot, out: &mut [u8]) {
    let (w, h) = (from.w, from.h);
    let (light, color) = out.split_at_mut(w * h);
    for (y, row) in light.chunks_exact_mut(w).enumerate() {
        for (o, p) in row.iter_mut().zip(from.data[y * from.stride..][..w * 4].chunks_exact(4)) {
            *o = ((i32::from(p[2]) * 11966 + i32::from(p[1]) * 40254 + i32::from(p[0]) * 4064 + (16 << 16) + 32768) >> 16) as u8;
        }
    }
    for (y, row) in color.chunks_exact_mut(w).take(h / 2).enumerate() {
        let (a, b) = (&from.data[2 * y * from.stride..][..w * 4], &from.data[(2 * y + 1) * from.stride..][..w * 4]);
        for ((o, p), q) in row.chunks_exact_mut(2).zip(a.chunks_exact(8)).zip(b.chunks_exact(8)) {
            let sum = |c: usize| i32::from(p[c]) + i32::from(p[c + 4]) + i32::from(q[c]) + i32::from(q[c + 4]);
            let (b, g, r) = (sum(0), sum(1), sum(2));
            let half = (128 << 18) + (1 << 17);
            o[0] = ((-6596 * r - 22189 * g + 28785 * b + half) >> 18).clamp(0, 255) as u8;
            o[1] = ((28785 * r - 26145 * g - 2640 * b + half) >> 18).clamp(0, 255) as u8;
        }
    }
}

/// The other way. `light` and `color` are the two parts, `stride` is the same for both.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn from_nv12(light: &[u8], color: &[u8], stride: usize, w: usize, h: usize, out: &mut [u8]) {
    for (y, row) in out.chunks_exact_mut(w * 4).take(h).enumerate() {
        let (l, c) = (&light[y * stride..][..w], &color[y / 2 * stride..][..w.next_multiple_of(2)]);
        for ((p, l), c) in row.chunks_mut(8).zip(l.chunks(2)).zip(c.chunks_exact(2)) {
            let (u, v) = (i32::from(c[0]) - 128, i32::from(c[1]) - 128);
            let (r, g, b) = (117489 * v, -13975 * u - 34925 * v, 138438 * u);
            for (p, l) in p.chunks_exact_mut(4).zip(l) {
                let y = (i32::from(*l) - 16) * 76309 + 32768;
                let to = |c: i32| ((y + c) >> 16).clamp(0, 255) as u8;
                p.copy_from_slice(&[to(b), to(g), to(r), 255]);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sheet(w: usize, h: usize, data: &mut [u8]) -> Sheet<'_> {
        Sheet { w, h, stride: w * 4, data }
    }

    #[test]
    fn sizes_an_encoder_takes() {
        assert_eq!(fitting(1920.0, 1080.0), (1920, 1080));
        assert_eq!(fitting(30.0, 200.0), (64, 200));
        assert_eq!(fitting(801.0, 601.0), (800, 600));
        assert_eq!(fitting(5120.0, 2880.0), (4096, 2304));
        assert_eq!(fitting(2880.0, 5120.0), (2304, 4096));
        assert_eq!(fitting(5120.0, 1440.0), (4096, 1152));
        assert_eq!(fitting(3024.0, 1964.0), (3024, 1964));
    }

    #[test]
    fn drawn_smaller_or_into_the_middle() {
        let data: Vec<u8> = (0..4 * 2).flat_map(|i| [i * 10, 100, 200, 255]).collect();
        let from = Shot { w: 4, h: 2, stride: 16, data: &data };
        let mut out = vec![7; 2 * 4];
        put(&from, &mut sheet(2, 1, &mut out));
        // The average of 0, 10, 40, 50 and of 20, 30, 60, 70.
        assert_eq!(out, [25, 100, 200, 255, 45, 100, 200, 255]);
        let mut out = vec![7; 8 * 4 * 4];
        put(&from, &mut sheet(8, 4, &mut out));
        assert_eq!((out[0], out[(8 + 2) * 4], out[(8 + 2) * 4 + 1], out[(8 + 6) * 4 + 1]), (0, 0, 100, 0));
    }

    #[test]
    fn a_click_is_marked() {
        let mut data = vec![255; 40 * 40 * 4];
        ring(&mut sheet(40, 40, &mut data), 20.0, 20.5, 18.0, 1.0);
        let at = |x: usize, y: usize| [data[(y * 40 + x) * 4], data[(y * 40 + x) * 4 + 1], data[(y * 40 + x) * 4 + 2]];
        assert_eq!((at(1, 1), at(36, 20)), ([255; 3], [1, 179, 245]));
        assert!(at(20, 20)[0] > 150 && at(20, 20)[0] < 180, "{:?}", at(20, 20));
        // At the edge of the picture and outside of it.
        for (x, y) in [(0.0, 0.0), (-50.0, 10.0), (39.0, 60.0), (500.0, 500.0)] {
            ring(&mut sheet(40, 40, &mut data), x, y, 15.0, 1.0);
        }
    }

    #[test]
    fn colours_there_and_back() {
        for c in [[0, 0, 0], [255, 255, 255], [0, 0, 255], [0, 255, 0], [255, 0, 0], [160, 90, 40], [100, 115, 78], [128, 128, 128]] {
            let data: Vec<u8> = (0..6 * 4).flat_map(|_| [c[0], c[1], c[2], 255]).collect();
            let mut mid = vec![0; 6 * 4 * 3 / 2];
            to_nv12(&Shot { w: 6, h: 4, stride: 24, data: &data }, &mut mid);
            let mut out = vec![0; data.len()];
            let (l, u) = mid.split_at(24);
            from_nv12(l, u, 6, 6, 4, &mut out);
            for (p, q) in out.chunks_exact(4).zip(data.chunks_exact(4)) {
                assert!(p.iter().zip(q).all(|(a, b)| a.abs_diff(*b) <= 2), "{q:?} became {p:?}");
            }
        }
        // White and black are where television has them.
        let mut mid = vec![0; 6];
        to_nv12(&Shot { w: 2, h: 2, stride: 8, data: &[255; 16] }, &mut mid);
        assert_eq!(mid, [235, 235, 235, 235, 128, 128]);
    }
}

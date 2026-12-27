//! A whole recording of a made-up screen with made-up sounds (see `sample.rs`), through the system's own encoders: recorded,
//! read back, cut, and saved as MP4 and GIF. One test, because the sample is chosen once for the program.

use std::path::PathBuf;
use std::time::Duration;

use capture_screen::{Monitor, Picture, Rect};
use capture_video::*;

const W: usize = 640;
const H: usize = 400;

fn folder() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("capture-video-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    // Four colours, one in each quarter.
    let data = (0..W * H)
        .flat_map(|i| match (i % W < W / 2, i / W < H / 2) {
            (true, true) => [200, 30, 40, 255],
            (false, true) => [30, 160, 60, 255],
            (true, false) => [30, 60, 200, 255],
            (false, false) => [240, 240, 240, 255],
        })
        .collect();
    std::fs::write(dir.join("screen-1.png"), Picture { w: W as u32, h: H as u32, data }.png()).unwrap();
    let screens = r#"{"monitors":[{"id":1,"rect":{"x":0,"y":0,"w":640,"h":400},"scale":1,"zoom":1,"main":true}],"windows":[]}"#;
    std::fs::write(dir.join("screens.json"), screens).unwrap();
    dir
}

fn near(p: &Picture, x: usize, y: usize, want: [u8; 3]) {
    let i = (y * p.w as usize + x) * 4;
    let got = &p.data[i..i + 3];
    assert!(got.iter().zip(want).all(|(a, b)| a.abs_diff(b) <= 6), "at {x}, {y}: {got:?}, not {want:?}");
}

#[test]
fn recorded_cut_and_saved() {
    let dir = folder();
    // SAFETY: nothing else runs yet that reads it.
    unsafe { std::env::set_var("PERECIX_CAPTURE_SAMPLE", &dir) };
    if !able() {
        eprintln!("this system has no encoder");
        return;
    }
    let all = Rect { x: 0.0, y: 0.0, w: W as f64, h: H as f64 };
    let screen = Monitor { id: 1, rect: all, scale: 1.0, zoom: 1.0, main: true };
    let file = dir.join("whole.mp4");
    let options = Options { microphone: true, sound: true, clicks: true, ..Options::default() };
    let r = Recorder::start(Target::Area(screen.clone(), all), options, &file).unwrap();
    std::thread::sleep(Duration::from_millis(2500));
    assert!(r.status().level > 0.05, "the microphone is heard");
    r.pause(true);
    let at = r.status().seconds;
    std::thread::sleep(Duration::from_millis(700));
    assert!(r.status().paused && r.status().seconds == at, "it stands");
    r.pause(false);
    std::thread::sleep(Duration::from_millis(1500));
    let made = r.finish().unwrap();
    println!("{:?}, {} bytes", made.info, std::fs::metadata(&file).unwrap().len());
    assert_eq!(made.trouble, None);
    assert!((118..=135).contains(&made.info.pictures), "{} pictures of about 4 seconds", made.info.pictures);
    assert_eq!(made.peaks.len() as u64, (made.info.pictures * 5).div_ceil(3));

    let got = info(&file).unwrap();
    assert_eq!((got.w, got.h, got.sound), (W as u32, H as u32, true));
    // Exactly: only so is a video without cuts copied instead of being made again.
    assert_eq!(got.pictures, made.info.pictures);
    let p = picture(&file, 60).unwrap();
    for (x, y, c) in [(10, 190, [200, 30, 40]), (630, 10, [30, 160, 60]), (10, 390, [30, 60, 200]), (630, 390, [240, 240, 240])] {
        near(&p, x, y, c);
    }

    // The beep and the flash are together: both come in the first tenth of every second.
    let flashes: Vec<bool> = (0..made.info.pictures).map(|n| picture(&file, n).unwrap().data[(5 * W + 5) * 4] > 128).collect();
    let first = |v: &[bool]| (1..v.len()).filter(|&i| v[i] && !v[i - 1]).map(|i| i as f64).collect::<Vec<_>>();
    let beeps: Vec<bool> = made.peaks.iter().map(|p| *p > 100).collect();
    let (seen, heard) = (first(&flashes), first(&beeps));
    println!("flashes at {seen:?} / 30 s, beeps at {heard:?} / 50 s");
    // A busy machine may miss a flash, as it is seen in three pictures only. A beep is never lost.
    assert!(seen.len() >= 2 && seen.len() <= heard.len() + 1 && heard.len() >= 3);
    // Nor is it always seen at its beginning: it lasts for a tenth of a second.
    for s in &seen {
        assert!(heard.iter().any(|h| (-0.06..0.14).contains(&(s / 30.0 - h / 50.0))), "a flash without a beep: {seen:?} {heard:?}");
    }

    // Without 0.5 to 2 seconds, and half as large.
    let pictures = got.pictures;
    let e = Export { keep: kept(pictures, &[(15, 60)], None), gif: false, width: Some(320), sound: true, over: vec![] };
    let (cut, mut steps) = (dir.join("cut.mp4"), Vec::new());
    export(&file, &e, &cut, &mut |p| {
        steps.push(p);
        true
    })
    .unwrap();
    let small = info(&cut).unwrap();
    println!("{small:?}, {} bytes", std::fs::metadata(&cut).unwrap().len());
    assert_eq!((small.w, small.h, small.sound), (320, 200, true));
    assert!(small.pictures.abs_diff(pictures - 45) <= 1, "{small:?}");
    assert!(steps.is_sorted() && steps.last() == Some(&1.0));
    for (n, was) in [(0, 0), (14, 14), (15, 60), (40, 85)] {
        let (a, b) = (picture(&cut, n).unwrap(), picture(&file, was).unwrap().small(320));
        let far = a.data.iter().zip(&b.data).map(|(a, b)| u64::from(a.abs_diff(*b))).sum::<u64>() / a.data.len() as u64;
        assert!(far <= 3, "picture {n} is not what {was} was: {far}");
    }

    // The whole of it is only copied; without sound it is not.
    let same = dir.join("same.mp4");
    export(&file, &Export { keep: vec![(0, pictures)], gif: false, width: None, sound: true, over: vec![] }, &same, &mut |_| true).unwrap();
    assert_eq!(std::fs::read(&same).unwrap(), std::fs::read(&file).unwrap());
    export(&file, &Export { keep: vec![(0, 30)], gif: false, width: None, sound: false, over: vec![] }, &same, &mut |_| true).unwrap();
    assert!(!info(&same).unwrap().sound);

    // Drawn on: a blue cover and a mosaic, each for a part of the time, one of them over the cut. The rest is as it was.
    let blue = Picture { w: 100, h: 80, data: [20, 40, 220, 255].repeat(100 * 80) }.png();
    let place = |from, to, x, y, what| Over { from, to, hides: true, x, y, w: 100, h: 40, block: 9.0, what };
    let over = vec![place(70, 90, 300, 180, What::Mosaic), place(10, 65, 20, 340, What::Drawn(blue))];
    let drawn = dir.join("drawn.mp4");
    export(&file, &Export { width: None, over: over.clone(), ..e.clone() }, &drawn, &mut |_| true).unwrap();
    let was = |n| picture(&file, n).unwrap();
    for (n, from, covered) in [(9, 9, false), (10, 10, true), (14, 14, true), (15, 60, true), (19, 64, true), (20, 65, false)] {
        let p = picture(&drawn, n).unwrap();
        for (x, y) in [(24, 344), (70, 360), (116, 376)] {
            near(&p, x, y, if covered { [20, 40, 220] } else { [30, 60, 200] });
        }
        near(&p, 10, 330, [30, 60, 200]);
        near(&p, 630, 390, [240, 240, 240]);
        assert_eq!(was(from).w, p.w);
    }
    // Where two colours met there is one block of their average.
    // The edge between two colours is at 320, in the middle of a block from 317 to 325.
    let edge = |p: &Picture| p.data[(190 * W + 318) * 4..][..5 * 4].chunks_exact(4).map(|q| q[0]).collect::<Vec<_>>();
    let (a, b) = (edge(&picture(&drawn, 30).unwrap()), edge(&was(75)));
    println!("across an edge: {b:?} became {a:?}");
    assert!(a.iter().max().unwrap() - a.iter().min().unwrap() < 30 && b.iter().max().unwrap() - b.iter().min().unwrap() > 100);
    // The whole of it is not only copied if something is drawn on it, and a drawing on a part that is cut out does not count.
    let all_of_it = Export { keep: vec![(0, pictures)], gif: false, width: None, sound: true, over };
    export(&file, &all_of_it, &same, &mut |_| true).unwrap();
    near(&picture(&same, 40).unwrap(), 70, 360, [20, 40, 220]);
    let late = vec![Over { from: pictures, to: pictures + 9, ..all_of_it.over[0].clone() }];
    export(&file, &Export { over: late, ..all_of_it }, &same, &mut |_| true).unwrap();
    assert_eq!(std::fs::read(&same).unwrap(), std::fs::read(&file).unwrap());

    let gif = dir.join("cut.gif");
    export(&file, &Export { gif: true, ..e.clone() }, &gif, &mut |_| true).unwrap();
    let bytes = std::fs::read(&gif).unwrap();
    println!("GIF: {} bytes", bytes.len());
    assert!(bytes.starts_with(b"GIF89a") && bytes[6..10] == [64, 1, 200, 0]);

    // Stopped in the middle: nothing remains.
    assert_eq!(export(&file, &e, &cut, &mut |p| p < 0.3), Err(Trouble::Stopped));
    assert!(!cut.exists());
    assert!(info(&dir.join("screens.json")).is_err() && info(&dir.join("none.mp4")).is_err());

    // Without any sound, and thrown away.
    let r = Recorder::start(Target::Area(screen, Rect { x: 100.0, y: 50.0, w: 301.0, h: 201.0 }), Options::default(), &file).unwrap();
    std::thread::sleep(Duration::from_millis(400));
    let made = r.finish().unwrap();
    assert_eq!((made.info.w, made.info.h, made.info.sound, made.peaks.len()), (300, 200, false, 0));
    std::fs::remove_dir_all(&dir).unwrap();
}

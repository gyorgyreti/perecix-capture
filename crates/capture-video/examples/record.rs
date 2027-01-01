//! For trying on a real screen: `cargo run -p capture-video --example record -- <part of a window's title> <seconds> <file.mp4> [area] [mic] [sound] [clicks]`.
//! `area` records the place of the window instead of the window itself.

use std::path::Path;
use std::time::Duration;

use capture_video::{Options, Recorder, Target};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let has = |w: &str| args[3..].iter().any(|a| a == w);
    println!("the screen may be seen: {}, microphone: {:?}", capture_screen::allowed(), capture_video::microphone());
    let window = capture_screen::windows(None).into_iter().find(|w| w.title.contains(&args[0])).expect("no such window");
    let screen = capture_screen::monitors().into_iter().find(|m| m.rect.has(window.rect.x + 1.0, window.rect.y + 1.0)).expect("no screen");
    let target = if has("area") { Target::Area(screen, window.rect) } else { Target::Window(screen, window) };
    let options = Options { microphone: has("mic"), sound: has("sound"), clicks: has("clicks"), leave_notes: true, own: None };
    let r = Recorder::start(target, options, Path::new(&args[2])).unwrap_or_else(|t| panic!("{t}"));
    for _ in 0..args[1].parse::<f64>().expect("seconds") as u32 * 4 {
        std::thread::sleep(Duration::from_millis(250));
        println!("{:?}", r.status());
    }
    let made = r.finish().unwrap_or_else(|t| panic!("{t}"));
    println!("{:?} {:?}, {} bytes, loudest {:?}", made.info, made.trouble, std::fs::metadata(&args[2]).unwrap().len(), made.peaks.iter().max());
    // Whether something moves in it, and the colours in the middle of its quarters.
    let at = |n: u64| capture_video::picture(Path::new(&args[2]), n).unwrap_or_else(|t| panic!("{t}"));
    let (a, b) = (at(made.info.pictures / 3), at(made.info.pictures * 2 / 3));
    println!("changed: {}", a.data != b.data);
    for (x, y) in [(1, 2), (3, 2), (1, 6), (3, 6)] {
        let i = ((b.h * y / 8 * b.w + b.w * x / 4) * 4) as usize;
        println!("colour: {:?}", &b.data[i..i + 3]);
    }
}

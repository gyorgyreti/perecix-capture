//! What the program sees, without taking a picture: `cargo run -p capture-screen --example list`

fn main() {
    println!("allowed: {}", capture_screen::allowed());
    for m in capture_screen::monitors() {
        println!("{m:?}");
    }
    let windows = capture_screen::windows(None);
    println!("{} windows, titles known: {}", windows.len(), windows.iter().any(|w| !w.title.is_empty()));
}

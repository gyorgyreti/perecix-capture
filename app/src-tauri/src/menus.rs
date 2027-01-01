//! The tray icon with its menu.

use tauri::image::Image;
use tauri::menu::{CheckMenuItemBuilder, Menu, MenuBuilder, SubmenuBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, Wry};

use crate::state::App;
use crate::{capture, windows};

const TRAY: &str = "main";

/// `ctrl+shift+1` as the system writes it.
fn label(combo: &str) -> String {
    let mac = cfg!(target_os = "macos");
    let one = |p: &str| match p {
        "ctrl" if mac => "⌃".into(),
        "shift" if mac => "⇧".into(),
        "alt" if mac => "⌥".into(),
        "cmd" if mac => "⌘".into(),
        "printscreen" => "Print Screen".into(),
        _ => p.chars().next().map(|c| c.to_uppercase().chain(p.chars().skip(1)).collect::<String>()).unwrap_or_default(),
    };
    combo.split('+').map(one).collect::<Vec<_>>().join(if mac { "" } else { "+" })
}

fn menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let st = app.state::<App>();
    let s = st.settings.lock().clone();
    let tr = |k: &str| st.tr(k);
    let with_key = |k: &str| match s.hotkey(k) {
        "" => tr(k),
        c => format!("{}   {}", tr(k), label(c)),
    };
    let mut later = SubmenuBuilder::new(app, tr("delay"));
    for k in ["area", "window", "screen"] {
        later = later.text(format!("later:{k}"), format!("{} ({})", tr(k), tr("seconds").replace("{n}", &s.delay.to_string()).to_lowercase()));
    }
    let mut m = MenuBuilder::new(app);
    for k in ["area", "window", "screen", "again", "bar"] {
        m = m.text(k, with_key(k));
    }
    let on = crate::video::on(app);
    m.item(&later.build()?)
        .separator()
        .text("video", if on { tr("video_stop") } else { with_key("video") })
        .separator()
        .text("clipboard", with_key("clipboard"))
        .text("library", tr("library"))
        .text("settings", tr("settings"))
        .item(&CheckMenuItemBuilder::with_id("tab", tr("tab")).checked(s.tab.visible).build(app)?)
        .separator()
        .text("quit", tr("quit"))
        .build()
}

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let mac = cfg!(target_os = "macos");
    let icon = Image::from_bytes(if mac { include_bytes!("../icons/tray-mac.png") } else { include_bytes!("../icons/tray.png") })?;
    TrayIconBuilder::with_id(TRAY).icon_templated(icon).tooltip("Perecix Capture").menu(&menu(app)?).build(app)?;
    Ok(())
}

pub fn refresh(app: &AppHandle) {
    let a = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let (Some(tray), Ok(m)) = (a.tray_by_id(TRAY), menu(&a)) {
            let _ = tray.set_menu(Some(m));
        }
    });
}

pub fn on_event(app: &AppHandle, event: &str) {
    match event {
        "quit" => app.exit(0),
        "library" => windows::open_main(app, "library", None),
        "settings" => windows::open_main(app, "settings", None),
        "tab" => {
            let _ = crate::state::change(app, |s| s.tab.visible = !s.tab.visible);
        }
        _ => match event.strip_prefix("later:") {
            Some(kind) => {
                let delay = app.state::<App>().settings.lock().delay;
                capture::run(app, kind, delay);
            }
            None => capture::run(app, event, 0),
        },
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn labels() {
        #[cfg(target_os = "macos")]
        assert_eq!(super::label("ctrl+shift+1"), "⌃⇧1");
        #[cfg(not(target_os = "macos"))]
        assert_eq!(super::label("ctrl+shift+a"), "Ctrl+Shift+A");
    }
}

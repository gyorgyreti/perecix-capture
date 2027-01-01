//! What Tauri does not do with windows: the overlay above everything, a window shown without taking the keyboard, and
//! giving the keyboard back to the program that had it.

#[cfg(target_os = "macos")]
mod imp {
    use objc2::rc::Retained;
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSApplication, NSApplicationActivationOptions, NSFontManager, NSRunningApplication, NSWindow, NSWindowAnimationBehavior, NSWindowCollectionBehavior, NSWorkspace};
    use tauri::WebviewWindow;

    /// The process of the program in front.
    pub type Front = i32;

    fn on_window(w: &WebviewWindow, f: impl FnOnce(&NSWindow) + Send + 'static) {
        let w2 = w.clone();
        let _ = w.run_on_main_thread(move || {
            if let Some(n) = w2.ns_window().ok().and_then(|p| unsafe { Retained::retain(p.cast::<NSWindow>()) }) {
                f(&n);
            }
        });
    }

    /// Above the menu bar, the Dock and full screen programs too, on every desktop.
    pub fn above_all(w: &WebviewWindow) {
        on_window(w, |n| {
            n.setLevel(1000);
            n.setAnimationBehavior(NSWindowAnimationBehavior::None);
            n.setCollectionBehavior(
                NSWindowCollectionBehavior::CanJoinAllSpaces | NSWindowCollectionBehavior::FullScreenAuxiliary | NSWindowCollectionBehavior::Stationary | NSWindowCollectionBehavior::IgnoresCycle,
            );
        });
    }

    /// Shows the window, but the keyboard stays where it is.
    pub fn show_quiet(w: &WebviewWindow) {
        on_window(w, |n| n.orderFrontRegardless());
    }

    /// The window's number for the system, to leave it out of the pictures.
    pub fn number(w: &WebviewWindow) -> Option<u32> {
        let (tx, rx) = std::sync::mpsc::channel();
        on_window(w, move |n| {
            let _ = tx.send(n.windowNumber());
        });
        rx.recv_timeout(std::time::Duration::from_millis(500)).ok().and_then(|n| u32::try_from(n).ok())
    }
    /// As `capture_screen` lists it.
    pub fn id(w: &WebviewWindow) -> Option<u64> {
        number(w).map(u64::from)
    }

    pub fn front() -> Option<Front> {
        let pid = NSWorkspace::sharedWorkspace().frontmostApplication()?.processIdentifier();
        (pid != std::process::id() as i32).then_some(pid)
    }
    /// Only if it is not a window of this app.
    pub fn front_of_others() -> Option<Front> {
        front()
    }

    pub fn give_back(app: &tauri::AppHandle, front: Front) {
        let _ = app.run_on_main_thread(move || {
            let (Some(other), Some(mt)) = (NSRunningApplication::runningApplicationWithProcessIdentifier(front), MainThreadMarker::new()) else { return };
            NSApplication::sharedApplication(mt).yieldActivationToApplication(&other);
            other.activateWithOptions(NSApplicationActivationOptions::empty());
        });
    }

    /// Names of the font families, as a web page can use them. Only on the main thread.
    pub fn fonts() -> Vec<String> {
        let Some(mt) = MainThreadMarker::new() else { return vec![] };
        NSFontManager::sharedFontManager(mt).availableFontFamilies().iter().map(|n| n.to_string()).collect()
    }

    pub fn restart_policy(app: &tauri::AppHandle, main_open: bool) {
        // With the main window open the app is in the Dock and in Cmd+Tab, otherwise only in the menu bar.
        let _ = app.set_activation_policy(if main_open { tauri::ActivationPolicy::Regular } else { tauri::ActivationPolicy::Accessory });
    }
    pub fn snipping_key() -> bool {
        false
    }
}

#[cfg(windows)]
mod imp {
    use tauri::WebviewWindow;
    use windows_sys::Win32::Graphics::Gdi::{EnumFontFamiliesExW, GetDC, ReleaseDC, DEFAULT_CHARSET, LOGFONTW, TEXTMETRICW};
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_DWORD, RRF_RT_REG_SZ};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId, SetForegroundWindow, ShowWindow, SW_SHOWNOACTIVATE};

    pub type Front = isize;

    pub fn above_all(_w: &WebviewWindow) {}
    pub fn show_quiet(w: &WebviewWindow) {
        if let Ok(h) = w.hwnd() {
            let h = h.0 as isize;
            let _ = w.run_on_main_thread(move || unsafe {
                ShowWindow(h as _, SW_SHOWNOACTIVATE);
            });
        }
    }
    pub fn number(_w: &WebviewWindow) -> Option<u32> {
        None
    }
    pub fn id(w: &WebviewWindow) -> Option<u64> {
        w.hwnd().ok().map(|h| h.0 as usize as u64)
    }
    pub fn front() -> Option<Front> {
        Some(unsafe { GetForegroundWindow() } as isize).filter(|h| *h != 0)
    }
    /// Only if it is not a window of this app.
    pub fn front_of_others() -> Option<Front> {
        front().filter(|h| {
            let mut process = 0;
            unsafe { GetWindowThreadProcessId(*h as _, &mut process) };
            process != std::process::id()
        })
    }
    pub fn give_back(app: &tauri::AppHandle, front: Front) {
        let _ = app.run_on_main_thread(move || unsafe {
            SetForegroundWindow(front as _);
        });
    }
    pub fn fonts() -> Vec<String> {
        unsafe extern "system" fn each(font: *const LOGFONTW, _: *const TEXTMETRICW, _: u32, names: isize) -> i32 {
            let (name, names) = unsafe { (&(*font).lfFaceName, &mut *(names as *mut Vec<String>)) };
            let name = String::from_utf16_lossy(&name[..name.iter().position(|c| *c == 0).unwrap_or(name.len())]);
            // It comes once for every script it knows.
            if !names.contains(&name) {
                names.push(name);
            }
            1
        }
        let mut names: Vec<String> = vec![];
        unsafe {
            let dc = GetDC(std::ptr::null_mut());
            let all = LOGFONTW { lfCharSet: DEFAULT_CHARSET, ..std::mem::zeroed() };
            EnumFontFamiliesExW(dc, &all, Some(each), &raw mut names as isize, 0);
            ReleaseDC(std::ptr::null_mut(), dc);
        }
        names
    }
    pub fn restart_policy(_app: &tauri::AppHandle, _main_open: bool) {}

    /// A short value of the registry: a number is its first two words, a text is its letters.
    fn registry(root: HKEY, key: &str, name: &str) -> Option<[u16; 16]> {
        let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
        let (key, name, mut value, mut size) = (wide(key), wide(name), [0u16; 16], 32);
        let result = unsafe { RegGetValueW(root, key.as_ptr(), name.as_ptr(), RRF_RT_REG_DWORD | RRF_RT_REG_SZ, std::ptr::null_mut(), value.as_mut_ptr().cast(), &mut size) };
        (result == 0).then_some(value)
    }
    /// "Use the Print screen key to open screen capture" of Windows. Where it was never switched, it counts as on since Windows 11 22H2.
    pub fn snipping_key() -> bool {
        registry(HKEY_CURRENT_USER, r"Control Panel\Keyboard", "PrintScreenKeyForSnippingEnabled").map_or_else(
            || {
                let build = registry(HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion", "CurrentBuildNumber");
                build.and_then(|b| String::from_utf16_lossy(&b).trim_end_matches('\0').parse::<u32>().ok()).is_some_and(|b| b >= 22621)
            },
            |v| v[0] != 0,
        )
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
mod imp {
    use tauri::WebviewWindow;

    pub type Front = ();

    pub fn above_all(_w: &WebviewWindow) {}
    pub fn show_quiet(w: &WebviewWindow) {
        let _ = w.show();
    }
    pub fn number(_w: &WebviewWindow) -> Option<u32> {
        None
    }
    pub fn id(_w: &WebviewWindow) -> Option<u64> {
        None
    }
    pub fn front() -> Option<Front> {
        None
    }
    pub fn front_of_others() -> Option<Front> {
        None
    }
    pub fn give_back(_app: &tauri::AppHandle, _front: Front) {}
    pub fn fonts() -> Vec<String> {
        vec![]
    }
    pub fn restart_policy(_app: &tauri::AppHandle, _main_open: bool) {}
    pub fn snipping_key() -> bool {
        false
    }
}

pub use imp::*;

#[cfg(all(test, windows))]
mod tests {
    #[test]
    fn the_fonts_of_windows() {
        let all = super::fonts();
        assert!(all.iter().any(|n| n == "Arial") && all.len() > 20, "{all:?}");
    }
}

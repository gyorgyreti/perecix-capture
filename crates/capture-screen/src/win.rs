//! Windows: GDI copies the screens, `PrintWindow` draws one window, also if others cover it.
//! Places are in pixels; the program is "per monitor DPI aware", so nothing is scaled behind its back.

use std::ffi::c_void;
use std::mem::{size_of, zeroed};
use std::ptr::{null, null_mut};
use std::time::{Duration, Instant};

use windows_sys::Win32::Foundation::{CloseHandle, HWND, LPARAM, RECT};
use windows_sys::Win32::Graphics::Dwm::{DwmFlush, DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS};
use windows_sys::Win32::Graphics::Gdi::{
    BitBlt, CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, EnumDisplayMonitors, GetDC, GetMonitorInfoW, ReleaseDC, SelectObject,
    BITMAPINFO, BITMAPINFOHEADER, BI_RGB, CAPTUREBLT, DIB_RGB_COLORS, HDC, HMONITOR, MONITORINFO, SRCCOPY,
};
use windows_sys::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};
use windows_sys::Win32::Storage::Xps::PrintWindow;
use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_ANY};
use windows_sys::Win32::System::Threading::{GetCurrentProcessId, OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION};
use windows_sys::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetClassNameW, GetForegroundWindow, GetWindowDisplayAffinity, GetWindowLongPtrW, GetWindowRect, GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible,
    SetWindowPos, GWL_EXSTYLE, GWL_STYLE, MONITORINFOF_PRIMARY, PW_RENDERFULLCONTENT, SWP_ASYNCWINDOWPOS, SWP_HIDEWINDOW, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
    SWP_NOZORDER, SWP_SHOWWINDOW, WDA_EXCLUDEFROMCAPTURE, WS_CAPTION, WS_EX_TRANSPARENT,
};

use crate::{Monitor, Picture, Rect, Trouble, Window, NOTES};

fn rect(r: &RECT) -> Rect {
    Rect { x: r.left.into(), y: r.top.into(), w: (r.right - r.left).into(), h: (r.bottom - r.top).into() }
}

pub fn monitors() -> Vec<Monitor> {
    unsafe extern "system" fn each(m: HMONITOR, _: HDC, _: *mut RECT, out: LPARAM) -> i32 {
        let out = &mut *(out as *mut Vec<Monitor>);
        let mut info: MONITORINFO = zeroed();
        info.cbSize = size_of::<MONITORINFO>() as u32;
        if GetMonitorInfoW(m, &mut info) != 0 {
            let (mut dx, mut dy) = (96, 96);
            GetDpiForMonitor(m, MDT_EFFECTIVE_DPI, &mut dx, &mut dy);
            let main = info.dwFlags & MONITORINFOF_PRIMARY != 0;
            out.push(Monitor { id: out.len() as u32 + 1, rect: rect(&info.rcMonitor), scale: 1.0, zoom: f64::from(dx) / 96.0, main });
        }
        1
    }
    let mut out: Vec<Monitor> = Vec::new();
    unsafe { EnumDisplayMonitors(null_mut(), null(), Some(each), &mut out as *mut _ as LPARAM) };
    out
}

fn title(h: HWND) -> String {
    let mut b = [0u16; 512];
    let n = unsafe { GetWindowTextW(h, b.as_mut_ptr(), b.len() as i32) };
    String::from_utf16_lossy(&b[..n.max(0) as usize])
}

/// Where the window is seen: Windows counts an invisible border into the window's own size.
fn bounds(h: HWND) -> Option<RECT> {
    let mut r: RECT = unsafe { zeroed() };
    let ok = unsafe { DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS as u32, &mut r as *mut _ as *mut c_void, size_of::<RECT>() as u32) } == 0
        || unsafe { GetWindowRect(h, &mut r) } != 0;
    ok.then_some(r)
}

fn process(h: HWND) -> u32 {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(h, &mut pid) };
    pid
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

/// The program's name as its maker wrote it ("Google Chrome"), or the name of its file.
fn app(h: HWND) -> String {
    let (mut path, mut n) = ([0u16; 1024], 1024u32);
    unsafe {
        let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, process(h));
        if p.is_null() {
            return String::new();
        }
        let ok = QueryFullProcessImageNameW(p, 0, path.as_mut_ptr(), &mut n);
        CloseHandle(p);
        if ok == 0 {
            return String::new();
        }
    }
    let file = String::from_utf16_lossy(&path[..n as usize]);
    let stem = file.rsplit(['\\', '/']).next().unwrap_or("").trim_end_matches(".exe").to_string();
    described(&path).filter(|d| !d.is_empty()).unwrap_or(stem)
}

fn described(path: &[u16]) -> Option<String> {
    unsafe {
        let size = GetFileVersionInfoSizeW(path.as_ptr(), null_mut());
        if size == 0 {
            return None;
        }
        let mut data = vec![0u8; size as usize];
        if GetFileVersionInfoW(path.as_ptr(), 0, size, data.as_mut_ptr().cast()) == 0 {
            return None;
        }
        let (mut at, mut len) = (null_mut::<c_void>(), 0u32);
        if VerQueryValueW(data.as_ptr().cast(), wide("\\VarFileInfo\\Translation").as_ptr(), &mut at, &mut len) == 0 || len < 4 {
            return None;
        }
        let lang = at.cast::<u16>();
        let name = format!("\\StringFileInfo\\{:04x}{:04x}\\FileDescription", lang.read_unaligned(), lang.add(1).read_unaligned());
        if VerQueryValueW(data.as_ptr().cast(), wide(&name).as_ptr(), &mut at, &mut len) == 0 || len == 0 {
            return None;
        }
        let s = std::slice::from_raw_parts(at.cast::<u16>(), len as usize);
        Some(String::from_utf16_lossy(s).trim_end_matches('\0').trim().to_string())
    }
}

/// Not what the user sees as a window: the mouse goes through it (something drawn over the whole screen), or it is not in
/// the pictures (the tabs of the Perecix apps at the edge of the screen).
fn passed(h: HWND) -> bool {
    let mut affinity = 0;
    unsafe { GetWindowLongPtrW(h, GWL_EXSTYLE) as u32 & WS_EX_TRANSPARENT != 0 || GetWindowDisplayAffinity(h, &mut affinity) != 0 && affinity == WDA_EXCLUDEFROMCAPTURE }
}

/// Every top window, from the front.
fn all() -> Vec<HWND> {
    unsafe extern "system" fn each(h: HWND, out: LPARAM) -> i32 {
        (*(out as *mut Vec<HWND>)).push(h);
        1
    }
    let mut all: Vec<HWND> = Vec::new();
    unsafe { EnumWindows(Some(each), &mut all as *mut _ as LPARAM) };
    all
}

pub fn windows(main: Option<u64>) -> Vec<Window> {
    let own = unsafe { GetCurrentProcessId() };
    all()
        .into_iter()
        .filter(|&h| unsafe { IsWindowVisible(h) != 0 && IsIconic(h) == 0 } && (process(h) != own || Some(h as usize as u64) == main) && !passed(h))
        .filter(|&h| {
            // A window of another virtual desktop, or of a sleeping store app, is there but not shown.
            let mut cloaked = 0u32;
            unsafe { DwmGetWindowAttribute(h, DWMWA_CLOAKED as u32, &mut cloaked as *mut _ as *mut c_void, 4) };
            let mut class = [0u16; 64];
            let n = unsafe { GetClassNameW(h, class.as_mut_ptr(), 64) }.max(0) as usize;
            cloaked == 0 && !["Progman", "WorkerW"].contains(&String::from_utf16_lossy(&class[..n]).as_str())
        })
        .filter_map(|h| {
            let (r, t) = (rect(&bounds(h)?), title(h));
            (r.w >= 40.0 && r.h >= 40.0 && !t.is_empty()).then(|| Window { id: h as usize as u64, rect: r, app: app(h), title: t })
        })
        .collect()
}

pub fn notes_installed() -> bool {
    let key = wide(&format!("Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{NOTES}"));
    let there = |root| unsafe { RegGetValueW(root, key.as_ptr(), wide("UninstallString").as_ptr(), RRF_RT_ANY, null_mut(), null_mut(), null_mut()) } == 0;
    there(HKEY_CURRENT_USER) || there(HKEY_LOCAL_MACHINE)
}

pub fn notes() -> Vec<u64> {
    // Only its ordinary window has a title bar.
    let bare = |h: HWND| unsafe { GetWindowLongPtrW(h, GWL_STYLE) } as u32 & WS_CAPTION != WS_CAPTION;
    all().into_iter().filter(|&h| unsafe { IsWindowVisible(h) } != 0 && bare(h) && [NOTES, "perecix-notes"].contains(&app(h).as_str())).map(|h| h as usize as u64).collect()
}

/// Hides windows of another program, or shows them again where they were. Hidden ones are waited for, but not long: the
/// other program may be busy.
pub fn set_shown(windows: &[u64], on: bool) {
    if windows.is_empty() {
        return;
    }
    let how = SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS | if on { SWP_SHOWWINDOW } else { SWP_HIDEWINDOW };
    for &w in windows {
        unsafe { SetWindowPos(w as usize as HWND, null_mut(), 0, 0, 0, 0, how) };
    }
    if !on {
        let end = Instant::now() + Duration::from_millis(400);
        while Instant::now() < end && windows.iter().any(|&w| unsafe { IsWindowVisible(w as usize as HWND) } != 0) {
            std::thread::sleep(Duration::from_millis(5));
        }
        // The screen is put together again twice: then they are surely not on it.
        for _ in 0..2 {
            unsafe { DwmFlush() };
        }
    }
}

pub fn in_front() -> (String, String) {
    let h = unsafe { GetForegroundWindow() };
    if h.is_null() {
        return Default::default();
    }
    (app(h), title(h))
}

pub fn allowed() -> bool {
    true
}
pub fn ask() {}

/// Lets `draw` draw on a sheet of this size, and gives back what is on it.
fn draw(w: i32, h: i32, draw: impl FnOnce(HDC, HDC) -> bool) -> Result<Picture, Trouble> {
    if w <= 0 || h <= 0 {
        return Err(Trouble::Failed("empty"));
    }
    unsafe {
        let screen = GetDC(null_mut());
        let dc = CreateCompatibleDC(screen);
        let mut info: BITMAPINFO = zeroed();
        info.bmiHeader = BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: w,
            // Negative: the first row is the top one.
            biHeight: -h,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB as _,
            ..zeroed()
        };
        let mut bits: *mut c_void = null_mut();
        let sheet = CreateDIBSection(dc, &info, DIB_RGB_COLORS, &mut bits, null_mut(), 0);
        let mut out = Err(Trouble::Failed("no memory for the picture"));
        if !sheet.is_null() {
            let before = SelectObject(dc, sheet);
            out = if draw(dc, screen) {
                let mut data = std::slice::from_raw_parts(bits.cast::<u8>(), (w * h * 4) as usize).to_vec();
                for p in data.chunks_exact_mut(4) {
                    p.swap(0, 2);
                    p[3] = 255;
                }
                Ok(Picture { w: w as u32, h: h as u32, data })
            } else {
                Err(Trouble::Failed("the system gave no picture"))
            };
            SelectObject(dc, before);
            DeleteObject(sheet);
        }
        DeleteDC(dc);
        ReleaseDC(null_mut(), screen);
        out
    }
}

/// Our own windows are left out by themselves: they are marked with `WDA_EXCLUDEFROMCAPTURE`.
pub fn monitor(m: &Monitor, _hide: &[u32]) -> Result<Picture, Trouble> {
    let (x, y, w, h) = (m.rect.x as i32, m.rect.y as i32, m.rect.w as i32, m.rect.h as i32);
    draw(w, h, |dc, screen| unsafe { BitBlt(dc, 0, 0, w, h, screen, x, y, SRCCOPY | CAPTUREBLT) } != 0)
}

pub fn window(w: &Window) -> Result<Picture, Trouble> {
    let h = w.id as usize as HWND;
    if unsafe { IsWindow(h) } == 0 {
        return Err(Trouble::Failed("the window has closed"));
    }
    let mut whole: RECT = unsafe { zeroed() };
    unsafe { GetWindowRect(h, &mut whole) };
    let seen = bounds(h).unwrap_or(whole);
    let p = draw(whole.right - whole.left, whole.bottom - whole.top, |dc, _| unsafe { PrintWindow(h, dc, PW_RENDERFULLCONTENT) } != 0)?;
    // Some programs draw nothing for it; the caller then cuts the window out of the screen's picture.
    if p.data.chunks_exact(4).all(|c| c[..3] == [0, 0, 0]) {
        return Err(Trouble::Failed("the window draws nothing"));
    }
    let r = rect(&seen);
    p.part(r.x - f64::from(whole.left), r.y - f64::from(whole.top), r.w, r.h).ok_or(Trouble::Failed("empty"))
}

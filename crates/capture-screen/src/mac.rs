//! macOS: ScreenCaptureKit takes the pictures (macOS 14 and later), Quartz lists the windows.

use std::ptr;
use std::sync::mpsc;
use std::time::Duration;

use block2::RcBlock;
use objc2::rc::{autoreleasepool, Retained};
use objc2::runtime::AnyObject;
use objc2::AnyThread;
use objc2_app_kit::NSWorkspace;
use objc2_core_foundation::{CFRetained, CGPoint, CGRect, CGSize};
use objc2_core_graphics::{
    kCGColorSpaceSRGB, kCGWindowBounds, kCGWindowLayer, kCGWindowAlpha, kCGWindowName, kCGWindowNumber, kCGWindowOwnerName,
    kCGWindowOwnerPID, kCGWindowSharingState, CGBitmapContextCreate, CGColorSpace, CGContext, CGDisplayBounds, CGDisplayCopyDisplayMode, CGDisplayMode,
    CGGetActiveDisplayList, CGImage, CGImageAlphaInfo, CGImageByteOrderInfo, CGMainDisplayID, CGPreflightScreenCaptureAccess,
    CGRequestScreenCaptureAccess, CGWindowListCopyWindowInfo, CGWindowListOption,
};
use objc2_foundation::{NSArray, NSDictionary, NSError, NSNumber, NSString};
use objc2_screen_capture_kit::{SCCaptureResolutionType, SCContentFilter, SCScreenshotManager, SCShareableContent, SCStreamConfiguration, SCWindow};

use crate::{Monitor, Picture, Rect, Trouble, Window, NOTES};

/// Something from one of the system's threads, handed over once.
struct Sent<T>(T);
unsafe impl<T> Send for Sent<T> {}

const PATIENCE: Duration = Duration::from_secs(8);

fn rect(r: CGRect) -> Rect {
    Rect { x: r.origin.x, y: r.origin.y, w: r.size.width, h: r.size.height }
}

pub fn monitors() -> Vec<Monitor> {
    let (mut ids, mut n) = ([0u32; 16], 0u32);
    unsafe { CGGetActiveDisplayList(16, ids.as_mut_ptr(), &mut n) };
    let main = CGMainDisplayID();
    ids[..n as usize]
        .iter()
        .map(|&id| {
            let mode = CGDisplayCopyDisplayMode(id);
            let (px, pt) = (CGDisplayMode::pixel_width(mode.as_deref()), CGDisplayMode::width(mode.as_deref()));
            let scale = if pt > 0 { px as f64 / pt as f64 } else { 1.0 };
            Monitor { id, rect: rect(CGDisplayBounds(id)), scale, zoom: scale, main: id == main }
        })
        .collect()
}

type Info = NSDictionary<NSString, AnyObject>;

fn number(d: &Info, key: &NSString) -> Option<f64> {
    d.objectForKey(key)?.downcast::<NSNumber>().ok().map(|n| n.doubleValue())
}
fn text(d: &Info, key: &NSString) -> String {
    d.objectForKey(key).and_then(|v| v.downcast::<NSString>().ok()).map(|s| s.to_string()).unwrap_or_default()
}
fn key(k: &objc2_core_foundation::CFString) -> &NSString {
    // The two are the same object, seen from two libraries.
    unsafe { &*ptr::from_ref(k).cast::<NSString>() }
}

/// Ordinary windows are in layer 0, those kept above them (sticky notes, a picture in picture) a little higher; from 20 the
/// Dock, the menu bar and the menus come.
const DOCK: f64 = 20.0;

/// Every window on the screens from the front.
struct Listed {
    pid: i32,
    /// Its layer.
    above: f64,
    /// It asks not to be in pictures.
    shy: bool,
    window: Window,
}

fn all() -> Vec<Listed> {
    autoreleasepool(|_| {
        let options = CGWindowListOption::OptionOnScreenOnly | CGWindowListOption::ExcludeDesktopElements;
        let Some(list) = CGWindowListCopyWindowInfo(options, 0) else { return Vec::new() };
        let list = unsafe { &*CFRetained::as_ptr(&list).as_ptr().cast::<NSArray<Info>>() };
        let (bounds, layer, alpha, name, id, owner, pid, sharing) =
            unsafe { (key(kCGWindowBounds), key(kCGWindowLayer), key(kCGWindowAlpha), key(kCGWindowName), key(kCGWindowNumber), key(kCGWindowOwnerName), key(kCGWindowOwnerPID), key(kCGWindowSharingState)) };
        let mut out = Vec::new();
        for d in list {
            let above = number(&d, layer).unwrap_or(-1.0);
            if !(0.0..DOCK).contains(&above) || number(&d, alpha).unwrap_or(1.0) < 0.05 {
                continue;
            }
            let Some(b) = d.objectForKey(bounds) else { continue };
            let b = unsafe { &*Retained::as_ptr(&b).cast::<Info>() };
            let side = |k: &str| number(b, &NSString::from_str(k)).unwrap_or(0.0);
            let r = Rect { x: side("X"), y: side("Y"), w: side("Width"), h: side("Height") };
            let window = Window { id: number(&d, id).unwrap_or(0.0) as u64, rect: r, app: text(&d, owner), title: text(&d, name) };
            out.push(Listed { pid: number(&d, pid).unwrap_or(0.0) as i32, above, shy: number(&d, sharing) == Some(0.0), window });
        }
        out
    })
}

/// Those that somebody can mean.
fn listed() -> Vec<Listed> {
    let screens = monitors();
    let mut out = all();
    out.retain(|l| {
        let r = &l.window.rect;
        // Over the whole screen and always above the others: something to draw on or to dim with.
        let cover = l.above > 0.0 && screens.iter().any(|m| r.w >= m.rect.w && r.h >= m.rect.h);
        // The tabs of the Perecix apps at the edge of the screen: nobody means to take one.
        r.w >= 40.0 && r.h >= 40.0 && !cover && !(l.shy && l.above > 0.0)
    });
    out
}

pub fn windows(main: Option<u64>) -> Vec<Window> {
    let own = std::process::id() as i32;
    listed().into_iter().filter(|l| l.pid != own || Some(l.window.id) == main).map(|l| l.window).collect()
}

pub fn notes_installed() -> bool {
    autoreleasepool(|_| NSWorkspace::sharedWorkspace().URLForApplicationWithBundleIdentifier(&NSString::from_str("hu.perecix.notes")).is_some())
}

pub fn notes() -> Vec<u64> {
    // Its ordinary window is never this small, is not kept above the others, and is called as the app.
    let note = |l: &Listed| l.above > 0.0 || l.window.rect.w < 720.0 || l.window.rect.h < 480.0 || !["", NOTES].contains(&l.window.title.as_str());
    all().into_iter().filter(|l| [NOTES, "perecix-notes"].contains(&l.window.app.as_str()) && note(l)).map(|l| l.window.id).collect()
}

pub fn in_front() -> (String, String) {
    autoreleasepool(|_| {
        let Some(app) = NSWorkspace::sharedWorkspace().frontmostApplication() else { return Default::default() };
        let pid = app.processIdentifier();
        let title = listed().into_iter().find(|l| l.pid == pid).map(|l| l.window.title).unwrap_or_default();
        (app.localizedName().map(|n| n.to_string()).unwrap_or_default(), title)
    })
}

pub fn allowed() -> bool {
    CGPreflightScreenCaptureAccess()
}

pub fn ask() {
    CGRequestScreenCaptureAccess();
}

/// The system answers on a thread of its own: this waits for it.
fn wait<T>(rx: &mpsc::Receiver<Sent<Option<T>>>) -> Result<T, Trouble> {
    match rx.recv_timeout(PATIENCE) {
        Ok(Sent(Some(v))) => Ok(v),
        Ok(Sent(None)) if !allowed() => Err(Trouble::NoPermission),
        Ok(Sent(None)) => Err(Trouble::Failed("the system gave no picture")),
        Err(_) => Err(Trouble::Failed("the system did not answer")),
    }
}

pub fn content() -> Result<Retained<SCShareableContent>, Trouble> {
    let (tx, rx) = mpsc::channel();
    let done = RcBlock::new(move |c: *mut SCShareableContent, _: *mut NSError| {
        let _ = tx.send(Sent(unsafe { Retained::retain(c) }));
    });
    unsafe { SCShareableContent::getShareableContentExcludingDesktopWindows_onScreenWindowsOnly_completionHandler(false, true, &done) };
    wait(&rx)
}

fn take(filter: &SCContentFilter, w: f64, h: f64, alone: bool) -> Result<Picture, Trouble> {
    let (tx, rx) = mpsc::channel();
    let done = RcBlock::new(move |i: *mut CGImage, _: *mut NSError| {
        let _ = tx.send(Sent(ptr::NonNull::new(i).map(|i| unsafe { CFRetained::retain(i) })));
    });
    unsafe {
        let c = SCStreamConfiguration::new();
        c.setWidth(w.round() as usize as _);
        c.setHeight(h.round() as usize as _);
        c.setShowsCursor(false);
        c.setCaptureResolution(SCCaptureResolutionType::Best);
        c.setColorSpaceName(kCGColorSpaceSRGB);
        if alone {
            c.setIgnoreShadowsSingleWindow(true);
            c.setShouldBeOpaque(false);
        }
        SCScreenshotManager::captureImageWithFilter_configuration_completionHandler(filter, &c, Some(&done));
    }
    let image = wait(&rx)?;
    pixels(&image).ok_or(Trouble::Failed("the picture can't be read"))
}

pub fn monitor(m: &Monitor, hide: &[u32]) -> Result<Picture, Trouble> {
    autoreleasepool(|_| {
        let c = content()?;
        let display = unsafe { c.displays() }.iter().find(|d| unsafe { d.displayID() } == m.id).ok_or(Trouble::Failed("no such screen"))?;
        let hidden: Vec<Retained<SCWindow>> = unsafe { c.windows() }.iter().filter(|w| hide.contains(&unsafe { w.windowID() })).collect();
        let filter = unsafe {
            SCContentFilter::initWithDisplay_excludingWindows(SCContentFilter::alloc(), &display, &NSArray::from_retained_slice(&hidden))
        };
        take(&filter, m.rect.w * m.scale, m.rect.h * m.scale, false)
    })
}

pub fn window(w: &Window) -> Result<Picture, Trouble> {
    autoreleasepool(|_| {
        let c = content()?;
        let win = unsafe { c.windows() }.iter().find(|x| u64::from(unsafe { x.windowID() }) == w.id).ok_or(Trouble::Failed("the window has closed"))?;
        let filter = unsafe { SCContentFilter::initWithDesktopIndependentWindow(SCContentFilter::alloc(), &win) };
        let (r, k) = unsafe { (filter.contentRect(), f64::from(filter.pointPixelScale())) };
        take(&filter, r.size.width * k, r.size.height * k, true)
    })
}

fn pixels(i: &CGImage) -> Option<Picture> {
    let (w, h) = (CGImage::width(Some(i)), CGImage::height(Some(i)));
    let mut data = vec![0u8; w * h * 4];
    let space = CGColorSpace::with_name(Some(unsafe { kCGColorSpaceSRGB }))?;
    let info = CGImageAlphaInfo::PremultipliedLast.0 | CGImageByteOrderInfo::Order32Big.0;
    let ctx = unsafe { CGBitmapContextCreate(data.as_mut_ptr().cast(), w, h, 8, w * 4, Some(&space), info) }?;
    let all = CGRect { origin: CGPoint { x: 0.0, y: 0.0 }, size: CGSize { width: w as f64, height: h as f64 } };
    CGContext::draw_image(Some(&ctx), all, Some(i));
    drop(ctx);
    // The rounded corners of a window are half transparent: their colour has to be what it was before that.
    for p in data.chunks_exact_mut(4).filter(|p| p[3] != 255 && p[3] != 0) {
        let a = u32::from(p[3]);
        for c in &mut p[..3] {
            *c = ((u32::from(*c) * 255 + a / 2) / a).min(255) as u8;
        }
    }
    Some(Picture { w: w as u32, h: h as u32, data })
}

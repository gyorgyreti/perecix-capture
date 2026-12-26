//! The picture.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use windows::core::{factory, Interface};
use windows::Foundation::TypedEventHandler;
use windows::Graphics::Capture::{Direct3D11CaptureFrame, Direct3D11CaptureFramePool, GraphicsCaptureItem, GraphicsCaptureSession};
use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
use windows::Graphics::DirectX::DirectXPixelFormat;
use windows::Graphics::SizeInt32;
use windows::Win32::Foundation::{HMODULE, HWND, POINT};
use windows::Win32::Graphics::Direct3D::{D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP};
use windows::Win32::Graphics::Direct3D11::*;
use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};
use windows::Win32::Graphics::Dxgi::IDXGIDevice;
use windows::Win32::Graphics::Gdi::{MonitorFromPoint, MONITOR_DEFAULTTONEAREST};
use windows::Win32::System::WinRT::Direct3D11::{CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess};
use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;
use windows::Win32::UI::WindowsAndMessaging::IsWindow;

use super::thread;
use crate::pixels::Shot;
use crate::record::{Eye, Options};
use crate::{Said, Target, Trouble};

/// The part of the picture that is wanted, in pixels.
#[derive(Clone, Copy, PartialEq)]
struct Part {
    x: u32,
    y: u32,
    w: u32,
    h: u32,
}

pub struct Screen {
    device: IDirect3DDevice,
    context: ID3D11DeviceContext,
    maker: ID3D11Device,
    pool: Direct3D11CaptureFramePool,
    session: GraphicsCaptureSession,
    _item: GraphicsCaptureItem,
    gone: Arc<AtomicBool>,
    /// The window's handle. Windows tells about its end only to a thread that waits for messages, so it is asked too.
    window: Option<isize>,
    /// How large the pool's pictures are.
    size: SizeInt32,
    /// `None`: the whole window.
    part: Option<Part>,
    /// The newest one, where it can be read.
    copy: Option<(ID3D11Texture2D, Part)>,
}

pub fn eye(target: &Target, _size: (u32, u32), _options: &Options) -> Said<Box<dyn Eye>> {
    thread();
    let (item, part) = unsafe {
        let make = factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()?;
        match target {
            Target::Area(m, r) => {
                let middle = POINT { x: (m.rect.x + m.rect.w / 2.0) as i32, y: (m.rect.y + m.rect.h / 2.0) as i32 };
                let item: GraphicsCaptureItem = make.CreateForMonitor(MonitorFromPoint(middle, MONITOR_DEFAULTTONEAREST))?;
                let n = |v: f64| v.round().max(0.0) as u32;
                (item, Some(Part { x: n(r.x - m.rect.x), y: n(r.y - m.rect.y), w: n(r.w), h: n(r.h) }))
            }
            Target::Window(_, w) => (make.CreateForWindow(HWND(w.id as usize as *mut _))?, None),
        }
    };
    let (maker, context) = card()?;
    let gone = Arc::new(AtomicBool::new(false));
    let end = gone.clone();
    item.Closed(&TypedEventHandler::new(move |_, _| {
        end.store(true, Ordering::Relaxed);
        Ok(())
    }))?;
    let device: IDirect3DDevice = unsafe { CreateDirect3D11DeviceFromDXGIDevice(&maker.cast::<IDXGIDevice>()?) }?.cast()?;
    let size = item.Size()?;
    let pool = Direct3D11CaptureFramePool::CreateFreeThreaded(&device, DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, size)?;
    let session = pool.CreateCaptureSession(&item)?;
    let _ = session.SetIsCursorCaptureEnabled(true);
    // Windows 11 can leave its yellow frame off.
    let _ = session.SetIsBorderRequired(false);
    session.StartCapture()?;
    let window = if let Target::Window(_, w) = target { Some(w.id as isize) } else { None };
    Ok(Box::new(Screen { device, context, maker, pool, session, _item: item, gone, window, size, part, copy: None }))
}

/// The graphics card, or a program that stands in for it.
fn card() -> Said<(ID3D11Device, ID3D11DeviceContext)> {
    let mut last = Trouble::failed("no graphics card");
    for kind in [D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP] {
        let (mut device, mut context) = (None, None);
        let made = unsafe {
            D3D11CreateDevice(None, kind, HMODULE::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT, None, D3D11_SDK_VERSION, Some(&mut device), None, Some(&mut context))
        };
        match (made, device, context) {
            (Ok(()), Some(d), Some(c)) => return Ok((d, c)),
            (Err(e), ..) => last = e.into(),
            _ => {}
        }
    }
    Err(last)
}

impl Screen {
    fn keep(&mut self, frame: &Direct3D11CaptureFrame) -> Said<()> {
        unsafe {
            let from: ID3D11Texture2D = frame.Surface()?.cast::<IDirect3DDxgiInterfaceAccess>()?.GetInterface()?;
            let (mut about, now) = (D3D11_TEXTURE2D_DESC::default(), frame.ContentSize()?);
            from.GetDesc(&mut about);
            let (w, h) = (about.Width.min(now.Width.max(1) as u32), about.Height.min(now.Height.max(1) as u32));
            let part = match self.part {
                None => Part { x: 0, y: 0, w, h },
                Some(p) => Part { w: p.w.min(w.saturating_sub(p.x)), h: p.h.min(h.saturating_sub(p.y)), ..p },
            };
            if part.w == 0 || part.h == 0 {
                return Err(Trouble::Gone);
            }
            if self.copy.as_ref().is_none_or(|(_, p)| (p.w, p.h) != (part.w, part.h)) {
                let about = D3D11_TEXTURE2D_DESC {
                    Width: part.w,
                    Height: part.h,
                    MipLevels: 1,
                    ArraySize: 1,
                    Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                    SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
                    Usage: D3D11_USAGE_STAGING,
                    BindFlags: 0,
                    CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
                    MiscFlags: 0,
                };
                let mut new = None;
                self.maker.CreateTexture2D(&about, None, Some(&mut new))?;
                self.copy = new.map(|t| (t, part));
            }
            if let Some((to, _)) = &self.copy {
                let b = D3D11_BOX { left: part.x, top: part.y, front: 0, right: part.x + part.w, bottom: part.y + part.h, back: 1 };
                self.context.CopySubresourceRegion(to, 0, 0, 0, 0, &from, 0, Some(&b));
            }
            if (now.Width, now.Height) != (self.size.Width, self.size.Height) && now.Width > 0 && now.Height > 0 {
                self.size = now;
                self.pool.Recreate(&self.device, DirectXPixelFormat::B8G8R8A8UIntNormalized, 2, now)?;
            }
        }
        Ok(())
    }
}

impl Eye for Screen {
    fn look(&mut self) -> Said<bool> {
        let closed = self.window.is_some_and(|w| !unsafe { IsWindow(Some(HWND(w as *mut _))) }.as_bool());
        if closed || self.gone.load(Ordering::Relaxed) {
            return Err(Trouble::Gone);
        }
        let mut newest = None;
        while let Ok(f) = self.pool.TryGetNextFrame() {
            newest = Some(f);
        }
        let Some(f) = newest else { return Ok(false) };
        let kept = self.keep(&f);
        let _ = f.Close();
        kept.map(|()| true)
    }

    fn show(&self, f: &mut dyn FnMut(&Shot)) {
        let Some((t, p)) = &self.copy else { return };
        unsafe {
            let mut m = D3D11_MAPPED_SUBRESOURCE::default();
            if self.context.Map(t, 0, D3D11_MAP_READ, 0, Some(&mut m)).is_ok() {
                let (stride, h) = (m.RowPitch as usize, p.h as usize);
                f(&Shot { w: p.w as usize, h, stride, data: std::slice::from_raw_parts(m.pData.cast(), stride * h) });
                self.context.Unmap(t, 0);
            }
        }
    }
}

impl Drop for Screen {
    fn drop(&mut self) {
        let _ = self.session.Close();
        let _ = self.pool.Close();
    }
}

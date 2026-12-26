//! Media Foundation. It is loaded while the program runs: the "N" editions of Windows come without it, and the app has to
//! start there too.

use std::ffi::c_void;
use std::sync::OnceLock;

use windows::core::{s, w, Interface, GUID, HRESULT, PCSTR, PCWSTR};
use windows::Win32::Media::MediaFoundation::*;
use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32};

use super::thread;
use crate::{Said, Trouble};

type Out = *mut *mut c_void;

pub struct Foundation {
    attributes: unsafe extern "system" fn(Out, u32) -> HRESULT,
    kind: unsafe extern "system" fn(Out) -> HRESULT,
    sample: unsafe extern "system" fn(Out) -> HRESULT,
    memory: unsafe extern "system" fn(u32, Out) -> HRESULT,
    writer: unsafe extern "system" fn(PCWSTR, *mut c_void, *mut c_void, Out) -> HRESULT,
    reader: unsafe extern "system" fn(PCWSTR, *mut c_void, Out) -> HRESULT,
}

fn load() -> Option<Foundation> {
    unsafe {
        let dll = |name: PCWSTR| LoadLibraryExW(name, None, LOAD_LIBRARY_SEARCH_SYSTEM32).ok();
        let (plat, files) = (dll(w!("mfplat.dll"))?, dll(w!("mfreadwrite.dll"))?);
        // SAFETY: the types are those of the functions, see mfapi.h and mfreadwrite.h.
        macro_rules! find {
            ($dll:expr, $name:expr) => {
                std::mem::transmute(GetProcAddress($dll, $name as PCSTR)?)
            };
        }
        let start: unsafe extern "system" fn(u32, u32) -> HRESULT = find!(plat, s!("MFStartup"));
        start(MF_VERSION, 0).ok().ok()?;
        Some(Foundation {
            attributes: find!(plat, s!("MFCreateAttributes")),
            kind: find!(plat, s!("MFCreateMediaType")),
            sample: find!(plat, s!("MFCreateSample")),
            memory: find!(plat, s!("MFCreateMemoryBuffer")),
            writer: find!(files, s!("MFCreateSinkWriterFromURL")),
            reader: find!(files, s!("MFCreateSourceReaderFromURL")),
        })
    }
}

pub fn get() -> Said<&'static Foundation> {
    static IT: OnceLock<Option<Foundation>> = OnceLock::new();
    thread();
    IT.get_or_init(load).as_ref().ok_or(Trouble::NoEncoder)
}

fn made<T: Interface>(f: impl FnOnce(Out) -> HRESULT) -> windows::core::Result<T> {
    let mut out = std::ptr::null_mut();
    f(&mut out).ok()?;
    // SAFETY: it has succeeded, so this is an object of that kind, and it is ours.
    Ok(unsafe { T::from_raw(out) })
}

impl Foundation {
    pub fn attributes(&self) -> windows::core::Result<IMFAttributes> {
        made(|o| unsafe { (self.attributes)(o, 8) })
    }
    pub fn sample(&self) -> windows::core::Result<IMFSample> {
        made(|o| unsafe { (self.sample)(o) })
    }
    pub fn memory(&self, size: usize) -> windows::core::Result<IMFMediaBuffer> {
        made(|o| unsafe { (self.memory)(size as u32, o) })
    }
    pub fn writer(&self, file: &[u16], how: &IMFAttributes) -> windows::core::Result<IMFSinkWriter> {
        made(|o| unsafe { (self.writer)(PCWSTR(file.as_ptr()), std::ptr::null_mut(), how.as_raw(), o) })
    }
    pub fn reader(&self, file: &[u16]) -> windows::core::Result<IMFSourceReader> {
        made(|o| unsafe { (self.reader)(PCWSTR(file.as_ptr()), std::ptr::null_mut(), o) })
    }

    /// The description of a picture or a sound.
    pub fn kind(&self, major: GUID, sub: GUID, numbers: &[(GUID, u32)], pairs: &[(GUID, u32, u32)]) -> windows::core::Result<IMFMediaType> {
        let t: IMFMediaType = made(|o| unsafe { (self.kind)(o) })?;
        unsafe {
            t.SetGUID(&MF_MT_MAJOR_TYPE, &major)?;
            t.SetGUID(&MF_MT_SUBTYPE, &sub)?;
            for (k, v) in numbers {
                t.SetUINT32(k, *v)?;
            }
            for (k, a, b) in pairs {
                t.SetUINT64(k, u64::from(*a) << 32 | u64::from(*b))?;
            }
        }
        Ok(t)
    }
}

/// The bytes of a buffer while `f` runs.
pub fn bytes<T>(b: &IMFMediaBuffer, f: impl FnOnce(&mut [u8]) -> T) -> windows::core::Result<T> {
    unsafe {
        let (mut at, mut most, mut len) = (std::ptr::null_mut(), 0, 0);
        b.Lock(&mut at, Some(&mut most), Some(&mut len))?;
        // A new buffer has no length yet, but all of it can be written.
        let n = if len == 0 { most } else { len };
        let out = f(std::slice::from_raw_parts_mut(at, n as usize));
        b.Unlock()?;
        Ok(out)
    }
}

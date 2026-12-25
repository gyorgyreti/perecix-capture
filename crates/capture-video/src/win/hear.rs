//! The sound: what the computer plays and what the microphone hears, both 48 000 times in a second in two channels, whatever
//! the devices themselves use.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use std::thread::JoinHandle;
use std::time::Duration;

use windows::Win32::Foundation::E_ACCESSDENIED;
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};

use super::thread;
use crate::record::{Hears, Source};
use crate::track::{Ear, Sample};
use crate::{Microphone, Said, RATE};

/// How long the system keeps what nobody has taken, in ten millionths of a second.
const KEEPS: i64 = 5_000_000;

fn open(source: Source) -> windows::core::Result<(IAudioClient, IAudioCaptureClient)> {
    const FLOAT: u16 = 3; // WAVE_FORMAT_IEEE_FLOAT
    let format = WAVEFORMATEX { wFormatTag: FLOAT, nChannels: 2, nSamplesPerSec: RATE, nAvgBytesPerSec: RATE * 8, nBlockAlign: 8, wBitsPerSample: 32, cbSize: 0 };
    let same = AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY;
    let (flow, flags) = match source {
        Source::Microphone => (eCapture, same),
        Source::Computer => (eRender, same | AUDCLNT_STREAMFLAGS_LOOPBACK),
    };
    unsafe {
        let all: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let client: IAudioClient = all.GetDefaultAudioEndpoint(flow, eConsole)?.Activate(CLSCTX_ALL, None)?;
        client.Initialize(AUDCLNT_SHAREMODE_SHARED, flags, KEEPS, 0, &format, None)?;
        let takes = client.GetService()?;
        Ok((client, takes))
    }
}

pub fn microphone() -> Microphone {
    thread();
    let there = unsafe {
        CoCreateInstance::<_, IMMDeviceEnumerator>(&MMDeviceEnumerator, None, CLSCTX_ALL).and_then(|all| all.GetDefaultAudioEndpoint(eCapture, eConsole))
    };
    if there.is_err() {
        return Microphone::None;
    }
    match open(Source::Microphone) {
        Ok(_) => Microphone::Ready,
        Err(e) if e.code() == E_ACCESSDENIED => Microphone::Denied,
        Err(_) => Microphone::None,
    }
}

struct Listener {
    over: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl Hears for Listener {}
impl Drop for Listener {
    fn drop(&mut self) {
        self.over.store(true, Ordering::Relaxed);
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}

pub fn listen(source: Source, ear: Arc<Ear>) -> Said<Box<dyn Hears>> {
    let over = Arc::new(AtomicBool::new(false));
    let (tx, rx) = mpsc::channel();
    let end = over.clone();
    let thread = std::thread::spawn(move || {
        thread();
        let mut first = Some(tx);
        while !end.load(Ordering::Relaxed) {
            let r = open(source).and_then(|(client, takes)| {
                unsafe { client.Start() }?;
                if let Some(tx) = first.take() {
                    let _ = tx.send(Ok(()));
                }
                hear(&takes, &ear, &end)
            });
            if let (Err(e), Some(tx)) = (&r, first.take()) {
                let _ = tx.send(Err(e.clone().into()));
                return;
            }
            // The headphones were taken off, for example: there may be another device in a moment.
            if !end.load(Ordering::Relaxed) {
                std::thread::sleep(Duration::from_millis(300));
            }
        }
    });
    let me = Listener { over, thread: Some(thread) };
    rx.recv().unwrap_or_else(|_| Err(crate::Trouble::failed("no sound")))?;
    Ok(Box::new(me))
}

fn hear(takes: &IAudioCaptureClient, ear: &Ear, end: &AtomicBool) -> windows::core::Result<()> {
    let mut piece: Vec<Sample> = Vec::new();
    while !end.load(Ordering::Relaxed) {
        std::thread::sleep(Duration::from_millis(8));
        piece.clear();
        unsafe {
            while takes.GetNextPacketSize()? > 0 {
                let (mut at, mut n, mut flags) = (std::ptr::null_mut(), 0, 0);
                takes.GetBuffer(&mut at, &mut n, &mut flags, None, None)?;
                if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 || at.is_null() {
                    piece.resize(piece.len() + n as usize, [0.0; 2]);
                } else {
                    piece.extend_from_slice(std::slice::from_raw_parts(at.cast::<Sample>(), n as usize));
                }
                takes.ReleaseBuffer(n)?;
            }
        }
        if !piece.is_empty() {
            ear.heard(&piece);
        }
    }
    Ok(())
}

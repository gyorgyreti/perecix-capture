//! What is seen and heard.

use std::sync::{mpsc, Arc};
use std::time::Duration;

use block2::RcBlock;
use capture_screen::Trouble as Shy;
use dispatch2::DispatchQueue;
use objc2::rc::{autoreleasepool, Retained};
use objc2::runtime::{AnyObject, NSObject, NSObjectProtocol, ProtocolObject};
use objc2::{define_class, msg_send, AnyThread, DefinedClass};
use objc2_av_foundation::{
    AVCaptureAudioDataOutput, AVCaptureAudioDataOutputSampleBufferDelegate, AVCaptureConnection, AVCaptureDeviceInput, AVCaptureOutput, AVCaptureSession,
};
use objc2_core_foundation::{CFRetained, CGPoint, CGRect, CGSize};
use objc2_core_graphics::kCGColorSpaceSRGB;
use objc2_core_media::{CMAudioFormatDescriptionGetStreamBasicDescription, CMSampleBuffer, CMTime};
use objc2_core_video::{
    kCVPixelFormatType_32BGRA, CVPixelBuffer, CVPixelBufferGetBaseAddress, CVPixelBufferGetBytesPerRow, CVPixelBufferGetHeight, CVPixelBufferGetWidth,
    CVPixelBufferLockBaseAddress, CVPixelBufferLockFlags, CVPixelBufferUnlockBaseAddress,
};
use objc2_foundation::{NSArray, NSDictionary, NSError, NSString};
use objc2_screen_capture_kit::{
    SCContentFilter, SCDisplay, SCRunningApplication, SCShareableContent, SCStream, SCStreamConfiguration, SCStreamDelegate, SCStreamOutput, SCStreamOutputType, SCWindow,
};
use parking_lot::Mutex;

use super::file::pcm;
use super::{device, trouble, Sent};
use crate::pixels::Shot;
use crate::record::{Eye, Hears, Options, Source};
use crate::track::{Ear, Sample};
use crate::{Said, Target, Trouble, RATE};

const PATIENCE: Duration = Duration::from_secs(8);

#[derive(Default)]
struct Newest {
    picture: Option<Sent<CFRetained<CVPixelBuffer>>>,
    new: bool,
    /// It has stopped by itself.
    ended: Option<Trouble>,
}

/// What the system calls.
struct Calls {
    newest: Arc<Mutex<Newest>>,
    ear: Option<Arc<Ear>>,
}

define_class!(
    // SAFETY: NSObject has no rules for its children, and this one has no Drop.
    #[unsafe(super(NSObject))]
    #[ivars = Calls]
    struct Called;

    unsafe impl NSObjectProtocol for Called {}

    unsafe impl SCStreamOutput for Called {
        #[unsafe(method(stream:didOutputSampleBuffer:ofType:))]
        fn output(&self, _: &SCStream, buffer: &CMSampleBuffer, kind: SCStreamOutputType) {
            if kind == SCStreamOutputType::Screen {
                // Without a picture it only says that nothing has changed.
                if let Some(p) = unsafe { buffer.image_buffer() } {
                    let mut n = self.ivars().newest.lock();
                    n.picture = Some(Sent(p));
                    n.new = true;
                }
            } else {
                self.heard(buffer);
            }
        }
    }

    unsafe impl SCStreamDelegate for Called {
        #[unsafe(method(stream:didStopWithError:))]
        fn stopped(&self, _: &SCStream, error: &NSError) {
            let why = match trouble(error) {
                Trouble::Failed(_) => Trouble::Gone,
                t => t,
            };
            self.ivars().newest.lock().ended = Some(why);
        }
    }

    unsafe impl AVCaptureAudioDataOutputSampleBufferDelegate for Called {
        #[unsafe(method(captureOutput:didOutputSampleBuffer:fromConnection:))]
        fn microphone(&self, _: &AVCaptureOutput, buffer: &CMSampleBuffer, _: &AVCaptureConnection) {
            self.heard(buffer);
        }
    }
);

impl Called {
    fn new(newest: Arc<Mutex<Newest>>, ear: Option<Arc<Ear>>) -> Retained<Self> {
        let this = Self::alloc().set_ivars(Calls { newest, ear });
        unsafe { msg_send![super(this), init] }
    }
    fn heard(&self, buffer: &CMSampleBuffer) {
        if let (Some(ear), Some(piece)) = (&self.ivars().ear, samples(buffer)) {
            ear.heard(&piece);
        }
    }
}

/// 32 bit samples of one or two channels, one after the other or each channel by itself.
pub fn samples(buffer: &CMSampleBuffer) -> Option<Vec<Sample>> {
    unsafe {
        let about = CMAudioFormatDescriptionGetStreamBasicDescription(&*buffer.format_description()?).as_ref()?;
        let (n, channels) = (usize::try_from(buffer.num_samples()).ok()?, about.mChannelsPerFrame as usize);
        const APART: u32 = 1 << 5;
        let apart = about.mFormatFlags & APART != 0;
        if n == 0 || channels == 0 || about.mBitsPerChannel != 32 {
            return None;
        }
        let mut all = vec![0f32; n * channels];
        let data = buffer.data_buffer()?;
        if data.copy_data_bytes(0, all.len() * 4, std::ptr::NonNull::new(all.as_mut_ptr())?.cast()) != 0 {
            return None;
        }
        let second = usize::from(channels > 1);
        Some((0..n).map(|i| if apart { [all[i], all[second * n + i]] } else { [all[i * channels], all[i * channels + second]] }).collect())
    }
}

struct Stream {
    stream: Retained<SCStream>,
    newest: Arc<Mutex<Newest>>,
    _calls: Retained<Called>,
}

impl Stream {
    fn start(filter: &SCContentFilter, config: &SCStreamConfiguration, kind: SCStreamOutputType, ear: Option<Arc<Ear>>) -> Said<Self> {
        let newest: Arc<Mutex<Newest>> = Arc::default();
        let calls = Called::new(newest.clone(), ear);
        let queue = DispatchQueue::new("hu.perecix.capture.stream", None);
        let (tx, rx) = mpsc::channel();
        let started = RcBlock::new(move |e: *mut NSError| {
            let _ = tx.send(unsafe { e.as_ref() }.map(trouble));
        });
        let stream = unsafe {
            let s = SCStream::initWithFilter_configuration_delegate(SCStream::alloc(), filter, config, Some(ProtocolObject::from_ref(&*calls)));
            s.addStreamOutput_type_sampleHandlerQueue_error(ProtocolObject::from_ref(&*calls), kind, Some(&queue)).map_err(|e| trouble(&e))?;
            s.startCaptureWithCompletionHandler(Some(&started));
            s
        };
        match rx.recv_timeout(PATIENCE) {
            Ok(None) => Ok(Self { stream, newest, _calls: calls }),
            Ok(Some(t)) => Err(t),
            Err(_) => Err(Trouble::failed("the system did not answer")),
        }
    }
}

impl Drop for Stream {
    fn drop(&mut self) {
        let (tx, rx) = mpsc::channel();
        let stopped = RcBlock::new(move |_: *mut NSError| {
            let _ = tx.send(());
        });
        unsafe { self.stream.stopCaptureWithCompletionHandler(Some(&stopped)) };
        let _ = rx.recv_timeout(Duration::from_secs(3));
    }
}

impl Hears for Stream {}

impl Eye for Stream {
    fn look(&mut self) -> Said<bool> {
        let mut n = self.newest.lock();
        match n.ended.take() {
            Some(t) => Err(t),
            None => Ok(std::mem::take(&mut n.new)),
        }
    }
    fn show(&self, f: &mut dyn FnMut(&Shot)) {
        let Some(p) = self.newest.lock().picture.as_ref().map(|p| p.0.clone()) else { return };
        unsafe {
            if CVPixelBufferLockBaseAddress(&p, CVPixelBufferLockFlags::ReadOnly) != 0 {
                return;
            }
            let (w, h, stride) = (CVPixelBufferGetWidth(&p), CVPixelBufferGetHeight(&p), CVPixelBufferGetBytesPerRow(&p));
            let at = CVPixelBufferGetBaseAddress(&p).cast::<u8>();
            if !at.is_null() {
                f(&Shot { w, h, stride, data: std::slice::from_raw_parts(at, stride * h) });
            }
            CVPixelBufferUnlockBaseAddress(&p, CVPixelBufferLockFlags::ReadOnly);
        }
    }
}

fn content() -> Said<Retained<SCShareableContent>> {
    capture_screen::content().map_err(|t| match t {
        Shy::NoPermission => Trouble::NoPermission,
        Shy::Failed(why) => Trouble::failed(why),
    })
}

/// A screen without this program and without the notes: whole programs are left out, so their windows that open later are too.
fn without(c: &SCShareableContent, display: &SCDisplay, options: &Options) -> Retained<SCContentFilter> {
    let own = std::process::id() as i32;
    let small: Vec<u64> = if options.leave_notes { capture_screen::notes() } else { Vec::new() };
    let notes = |a: &SCRunningApplication| options.leave_notes && unsafe { a.bundleIdentifier() }.to_string() == "hu.perecix.notes";
    unsafe {
        let apps: Vec<_> = c.applications().iter().filter(|a| a.processID() == own || notes(a)).collect();
        // Their ordinary windows are recorded like any other.
        let ordinary = |w: &SCWindow| {
            let id = w.windowID();
            w.owningApplication().is_some_and(|a| if a.processID() == own { Some(id) == options.own } else { notes(&a) && !small.contains(&u64::from(id)) })
        };
        let except: Vec<_> = c.windows().iter().filter(|w| ordinary(w)).collect();
        SCContentFilter::initWithDisplay_excludingApplications_exceptingWindows(
            SCContentFilter::alloc(),
            display,
            &NSArray::from_retained_slice(&apps),
            &NSArray::from_retained_slice(&except),
        )
    }
}

fn config(w: u32, h: u32, per_second: i32) -> Retained<SCStreamConfiguration> {
    unsafe {
        let c = SCStreamConfiguration::new();
        c.setWidth(w as usize);
        c.setHeight(h as usize);
        c.setMinimumFrameInterval(CMTime::new(1, per_second));
        c.setPixelFormat(kCVPixelFormatType_32BGRA);
        c
    }
}

pub fn eye(target: &Target, (w, h): (u32, u32), options: &Options) -> Said<Box<dyn Eye>> {
    autoreleasepool(|_| {
        let c = content()?;
        // Twice as often as it is written, so that what is written is never old.
        let config = config(w, h, 60);
        unsafe {
            config.setShowsCursor(true);
            config.setScalesToFit(true);
            config.setColorSpaceName(kCGColorSpaceSRGB);
            config.setQueueDepth(6);
        }
        let filter = match target {
            Target::Area(m, r) => {
                let d = unsafe { c.displays() }.iter().find(|d| unsafe { d.displayID() } == m.id).ok_or(Trouble::Gone)?;
                let origin = CGPoint { x: r.x - m.rect.x, y: r.y - m.rect.y };
                unsafe { config.setSourceRect(CGRect { origin, size: CGSize { width: r.w, height: r.h } }) };
                without(&c, &d, options)
            }
            Target::Window(_, w) => {
                let w = unsafe { c.windows() }.iter().find(|x| u64::from(unsafe { x.windowID() }) == w.id).ok_or(Trouble::Gone)?;
                unsafe {
                    config.setIgnoreShadowsSingleWindow(true);
                    SCContentFilter::initWithDesktopIndependentWindow(SCContentFilter::alloc(), &w)
                }
            }
        };
        Ok(Box::new(Stream::start(&filter, &config, SCStreamOutputType::Screen, None)?) as Box<dyn Eye>)
    })
}

struct Microphone {
    session: Retained<AVCaptureSession>,
    _calls: Retained<Called>,
}

impl Hears for Microphone {}
impl Drop for Microphone {
    fn drop(&mut self) {
        unsafe { self.session.stopRunning() };
    }
}

pub fn listen(source: Source, ear: Arc<Ear>) -> Said<Box<dyn Hears>> {
    autoreleasepool(|_| {
        if source == Source::Computer {
            let c = content()?;
            let d = unsafe { c.displays() }.firstObject().ok_or(Trouble::Gone)?;
            // A picture belongs to it too, but nobody looks at it.
            let config = config(2, 2, 1);
            unsafe {
                config.setCapturesAudio(true);
                config.setSampleRate(RATE as isize);
                config.setChannelCount(2);
                config.setExcludesCurrentProcessAudio(true);
            }
            let filter = unsafe { SCContentFilter::initWithDisplay_excludingWindows(SCContentFilter::alloc(), &d, &NSArray::new()) };
            return Ok(Box::new(Stream::start(&filter, &config, SCStreamOutputType::Audio, Some(ear))?) as Box<dyn Hears>);
        }
        let device = device().ok_or_else(|| Trouble::failed("no microphone"))?;
        let calls = Called::new(Arc::default(), Some(ear));
        let queue = DispatchQueue::new("hu.perecix.capture.microphone", None);
        let session = unsafe {
            let input = AVCaptureDeviceInput::deviceInputWithDevice_error(&device).map_err(|e| trouble(&e))?;
            let output = AVCaptureAudioDataOutput::new();
            let settings: Retained<NSDictionary<NSString, AnyObject>> = pcm(1);
            output.setAudioSettings(Some(&settings));
            output.setSampleBufferDelegate_queue(Some(ProtocolObject::from_ref(&*calls)), Some(&queue));
            let session = AVCaptureSession::new();
            if !session.canAddInput(&input) || !session.canAddOutput(&output) {
                return Err(Trouble::failed("the microphone can't be used"));
            }
            session.addInput(&input);
            session.addOutput(&output);
            session.startRunning();
            session
        };
        Ok(Box::new(Microphone { session, _calls: calls }) as Box<dyn Hears>)
    })
}

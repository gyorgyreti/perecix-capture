//! Writing and reading MP4.

use std::collections::VecDeque;
use std::path::Path;
use std::ptr::{self, NonNull};
use std::sync::mpsc;
use std::time::{Duration, Instant};

use block2::RcBlock;
use objc2::rc::{autoreleasepool, Retained};
use objc2::runtime::AnyObject;
use objc2_av_foundation::*;
use objc2_core_audio_types::{kAudioFormatLinearPCM, kAudioFormatMPEG4AAC, AudioStreamBasicDescription};
use objc2_core_foundation::CFRetained;
use objc2_core_media::{kCMTimePositiveInfinity, CMAudioFormatDescriptionCreate, CMAudioSampleBufferCreateReadyWithPacketDescriptions, CMBlockBuffer, CMFormatDescription, CMSampleBuffer, CMTime, CMTimeRange};
use objc2_core_video::{
    kCVPixelBufferHeightKey, kCVPixelBufferIOSurfacePropertiesKey, kCVPixelBufferPixelFormatTypeKey, kCVPixelBufferWidthKey, kCVPixelFormatType_32BGRA, CVPixelBuffer,
    CVPixelBufferGetBaseAddress, CVPixelBufferGetBytesPerRow, CVPixelBufferGetHeight, CVPixelBufferGetWidth, CVPixelBufferLockBaseAddress, CVPixelBufferLockFlags,
    CVPixelBufferPool, CVPixelBufferUnlockBaseAddress,
};
use objc2_foundation::{NSDictionary, NSNumber, NSString, NSURL};

use super::source::samples;
use super::{audio, trouble};
use crate::pixels::{Sheet, Shot};
use crate::track::Sample;
use crate::{Info, Said, Trouble, FPS, RATE};

// These belong to AVFAudio; for so few no other package is needed.
#[link(name = "AVFoundation", kind = "framework")]
unsafe extern "C" {
    static AVFormatIDKey: Option<&'static NSString>;
    static AVSampleRateKey: Option<&'static NSString>;
    static AVNumberOfChannelsKey: Option<&'static NSString>;
    static AVLinearPCMBitDepthKey: Option<&'static NSString>;
    static AVLinearPCMIsFloatKey: Option<&'static NSString>;
    static AVLinearPCMIsBigEndianKey: Option<&'static NSString>;
    static AVLinearPCMIsNonInterleaved: Option<&'static NSString>;
    static AVEncoderBitRateKey: Option<&'static NSString>;
}

type Settings = Retained<NSDictionary<NSString, AnyObject>>;

fn settings(of: &[(Option<&NSString>, Retained<AnyObject>)]) -> Settings {
    let keys: Vec<&NSString> = of.iter().map(|(k, _)| k.expect("AVFoundation")).collect();
    let values: Vec<Retained<AnyObject>> = of.iter().map(|(_, v)| v.clone()).collect();
    NSDictionary::from_retained_objects(&keys, &values)
}
fn n(v: u32) -> Retained<AnyObject> {
    NSNumber::new_u32(v).into()
}
fn yes(v: bool) -> Retained<AnyObject> {
    NSNumber::new_bool(v).into()
}
fn s(v: Option<&'static NSString>) -> Retained<AnyObject> {
    v.expect("AVFoundation").copy_any()
}
trait CopyAny {
    fn copy_any(&self) -> Retained<AnyObject>;
}
impl CopyAny for NSString {
    fn copy_any(&self) -> Retained<AnyObject> {
        NSString::from_str(&self.to_string()).into()
    }
}
/// The two are the same object, seen from two libraries.
fn cf(k: &'static objc2_core_foundation::CFString) -> Option<&'static NSString> {
    Some(unsafe { &*ptr::from_ref(k).cast::<NSString>() })
}

/// Plain samples, 32 bits each.
pub fn pcm(channels: u32) -> Settings {
    unsafe {
        settings(&[
            (AVFormatIDKey, n(kAudioFormatLinearPCM)),
            (AVSampleRateKey, n(RATE)),
            (AVNumberOfChannelsKey, n(channels)),
            (AVLinearPCMBitDepthKey, n(32)),
            (AVLinearPCMIsFloatKey, yes(true)),
            (AVLinearPCMIsBigEndianKey, yes(false)),
            (AVLinearPCMIsNonInterleaved, yes(false)),
        ])
    }
}

fn url(file: &Path) -> Said<Retained<NSURL>> {
    NSURL::from_file_path(file).ok_or_else(|| Trouble::failed("not a file's name"))
}

pub struct Writer {
    writer: Retained<AVAssetWriter>,
    video: Retained<AVAssetWriterInput>,
    pictures: Retained<AVAssetWriterInputPixelBufferAdaptor>,
    sound: Option<(Retained<AVAssetWriterInput>, CFRetained<CMFormatDescription>)>,
    /// The picture that is written now.
    now: Option<CFRetained<CVPixelBuffer>>,
    heard: i64,
    waiting: VecDeque<Vec<Sample>>,
    ends: bool,
    done: bool,
}

impl Writer {
    /// `live`: a recording, which can't wait for the encoder.
    pub fn create(file: &Path, (w, h): (u32, u32), bits: u32, sound: bool, live: bool) -> Said<Self> {
        let _ = std::fs::remove_file(file);
        autoreleasepool(|_| unsafe {
            let writer = AVAssetWriter::assetWriterWithURL_fileType_error(&*url(file)?, AVFileTypeMPEG4.expect("AVFoundation")).map_err(|e| trouble(&e))?;
            let color = settings(&[
                (AVVideoColorPrimariesKey, s(AVVideoColorPrimaries_ITU_R_709_2)),
                (AVVideoTransferFunctionKey, s(AVVideoTransferFunction_IEC_sRGB)),
                (AVVideoYCbCrMatrixKey, s(AVVideoYCbCrMatrix_ITU_R_709_2)),
            ]);
            let how = settings(&[
                (AVVideoAverageBitRateKey, n(bits)),
                (AVVideoExpectedSourceFrameRateKey, n(FPS)),
                // One whole picture in every second: jumping to any place is quick.
                (AVVideoMaxKeyFrameIntervalKey, n(FPS)),
                (AVVideoAllowFrameReorderingKey, yes(false)),
                (AVVideoProfileLevelKey, s(AVVideoProfileLevelH264HighAutoLevel)),
            ]);
            let set = settings(&[
                (AVVideoCodecKey, s(AVVideoCodecTypeH264)),
                (AVVideoWidthKey, n(w)),
                (AVVideoHeightKey, n(h)),
                (AVVideoColorPropertiesKey, color.into()),
                (AVVideoCompressionPropertiesKey, how.into()),
            ]);
            let video = AVAssetWriterInput::assetWriterInputWithMediaType_outputSettings(AVMediaTypeVideo.expect("AVFoundation"), Some(&set));
            video.setExpectsMediaDataInRealTime(live);
            let buffers = settings(&[
                (cf(kCVPixelBufferPixelFormatTypeKey), n(kCVPixelFormatType_32BGRA)),
                (cf(kCVPixelBufferWidthKey), n(w)),
                (cf(kCVPixelBufferHeightKey), n(h)),
                (cf(kCVPixelBufferIOSurfacePropertiesKey), settings(&[]).into()),
            ]);
            let pictures = AVAssetWriterInputPixelBufferAdaptor::assetWriterInputPixelBufferAdaptorWithAssetWriterInput_sourcePixelBufferAttributes(&video, Some(&buffers));
            writer.addInput(&video);
            let sound = if sound {
                let set = settings(&[(AVFormatIDKey, n(kAudioFormatMPEG4AAC)), (AVSampleRateKey, n(RATE)), (AVNumberOfChannelsKey, n(2)), (AVEncoderBitRateKey, n(160_000))]);
                let input = AVAssetWriterInput::assetWriterInputWithMediaType_outputSettings(audio(), Some(&set));
                input.setExpectsMediaDataInRealTime(live);
                writer.addInput(&input);
                Some((input, plain()?))
            } else {
                None
            };
            writer.setShouldOptimizeForNetworkUse(true);
            let me = Self { writer, video, pictures, sound, now: None, heard: 0, waiting: VecDeque::new(), ends: false, done: false };
            if !me.writer.startWriting() {
                return Err(me.why());
            }
            me.writer.startSessionAtSourceTime(CMTime::new(0, FPS as i32));
            Ok(me)
        })
    }

    fn why(&self) -> Trouble {
        unsafe { self.writer.error() }.map_or_else(|| Trouble::failed("the file can't be written"), |e| trouble(&e))
    }

    /// Waits until the picture (or the sound) can be given. The two are written side by side: the one that is behind has to go
    /// on meanwhile.
    fn wait(&mut self, picture: bool) -> Said<()> {
        let from = Instant::now();
        loop {
            self.pump()?;
            if if picture { unsafe { self.video.isReadyForMoreMediaData() } } else { self.sound.is_none() } {
                return Ok(());
            }
            if unsafe { self.writer.status() } != AVAssetWriterStatus::Writing {
                return Err(self.why());
            }
            if from.elapsed() > Duration::from_secs(20) {
                return Err(Trouble::failed("the encoder does not answer"));
            }
            std::thread::sleep(Duration::from_millis(1));
        }
    }

    /// Gives the sound that waits, as long as it is taken.
    fn pump(&mut self) -> Said<()> {
        let Some((input, format)) = &self.sound else { return Ok(()) };
        while unsafe { input.isReadyForMoreMediaData() } {
            let Some(piece) = self.waiting.pop_front() else { break };
            let no = || Trouble::failed("no memory for the sound");
            let size = size_of_val(&piece[..]);
            let ok = autoreleasepool(|_| -> Said<bool> {
                unsafe {
                    let mut out = ptr::null_mut();
                    const NOW: u32 = 1; // kCMBlockBufferAssureMemoryNowFlag
                    CMBlockBuffer::create_with_memory_block(None, ptr::null_mut(), size, None, ptr::null(), 0, size, NOW, NonNull::from(&mut out));
                    let block = CFRetained::from_raw(NonNull::new(out).ok_or_else(no)?);
                    CMBlockBuffer::replace_data_bytes(NonNull::from(&piece[..]).cast(), &block, 0, size);
                    let (mut out, at) = (ptr::null_mut(), CMTime::new(self.heard, RATE as i32));
                    CMAudioSampleBufferCreateReadyWithPacketDescriptions(None, &block, format, piece.len() as isize, at, ptr::null(), NonNull::from(&mut out));
                    let buffer = CFRetained::from_raw(NonNull::new(out).ok_or_else(no)?);
                    Ok(input.appendSampleBuffer(&buffer))
                }
            })?;
            self.heard += piece.len() as i64;
            if !ok {
                return Err(self.why());
            }
        }
        if self.ends && self.waiting.is_empty() {
            unsafe { input.markAsFinished() };
            self.sound = None;
        }
        Ok(())
    }

    /// The next pictures will look like this.
    pub fn draw(&mut self, f: &mut dyn FnMut(&mut Sheet)) -> Said<()> {
        unsafe {
            let pool = self.pictures.pixelBufferPool().ok_or_else(|| self.why())?;
            let mut out = ptr::null_mut();
            CVPixelBufferPool::create_pixel_buffer(None, &pool, NonNull::from(&mut out));
            let p = CFRetained::from_raw(NonNull::new(out).ok_or_else(|| Trouble::failed("no memory for a picture"))?);
            if CVPixelBufferLockBaseAddress(&p, CVPixelBufferLockFlags(0)) != 0 {
                return Err(Trouble::failed("no memory for a picture"));
            }
            let (w, h, stride) = (CVPixelBufferGetWidth(&p), CVPixelBufferGetHeight(&p), CVPixelBufferGetBytesPerRow(&p));
            f(&mut Sheet { w, h, stride, data: std::slice::from_raw_parts_mut(CVPixelBufferGetBaseAddress(&p).cast(), stride * h) });
            CVPixelBufferUnlockBaseAddress(&p, CVPixelBufferLockFlags(0));
            self.now = Some(p);
        }
        Ok(())
    }

    /// Writes it as the picture of this number.
    pub fn picture(&mut self, number: u64) -> Said<()> {
        self.wait(true)?;
        let p = self.now.as_ref().ok_or_else(|| Trouble::failed("nothing is drawn"))?;
        let ok = autoreleasepool(|_| unsafe { self.pictures.appendPixelBuffer_withPresentationTime(p, CMTime::new(number as i64, FPS as i32)) });
        if ok { Ok(()) } else { Err(self.why()) }
    }

    /// The sound that follows what was given before.
    pub fn sound(&mut self, piece: Vec<Sample>) -> Said<()> {
        if self.sound.is_some() && !piece.is_empty() {
            self.waiting.push_back(piece);
        }
        self.pump()
    }

    /// No more sound comes: the pictures don't have to wait for it any longer.
    pub fn sound_ends(&mut self) -> Said<()> {
        self.ends = true;
        self.pump()
    }

    pub fn finish(mut self, pictures: u64) -> Said<()> {
        unsafe { self.video.markAsFinished() };
        self.ends = true;
        self.wait(false)?;
        self.done = true;
        let (tx, rx) = mpsc::channel();
        let ready = RcBlock::new(move || {
            let _ = tx.send(());
        });
        unsafe {
            self.writer.endSessionAtSourceTime(CMTime::new(pictures as i64, FPS as i32));
            self.writer.finishWritingWithCompletionHandler(&ready);
        }
        // Moving the list of contents to the front of a long recording takes a while.
        let _ = rx.recv_timeout(Duration::from_secs(300));
        if unsafe { self.writer.status() } == AVAssetWriterStatus::Completed { Ok(()) } else { Err(self.why()) }
    }
}

impl Drop for Writer {
    fn drop(&mut self) {
        if !self.done && unsafe { self.writer.status() } == AVAssetWriterStatus::Writing {
            unsafe { self.writer.cancelWriting() };
        }
    }
}

/// Two channels of 32 bit samples, side by side.
fn plain() -> Said<CFRetained<CMFormatDescription>> {
    let mut about = AudioStreamBasicDescription {
        mSampleRate: f64::from(RATE),
        mFormatID: kAudioFormatLinearPCM,
        mFormatFlags: 1 | 8, // float, packed
        mBytesPerPacket: 8,
        mFramesPerPacket: 1,
        mBytesPerFrame: 8,
        mChannelsPerFrame: 2,
        mBitsPerChannel: 32,
        mReserved: 0,
    };
    let mut out = ptr::null();
    unsafe {
        CMAudioFormatDescriptionCreate(None, NonNull::from(&mut about), 0, ptr::null(), 0, ptr::null(), None, NonNull::from(&mut out));
        NonNull::new(out.cast_mut()).map(|p| CFRetained::from_raw(p)).ok_or_else(|| Trouble::failed("no sound format"))
    }
}

struct Reading {
    reader: Retained<AVAssetReader>,
    output: Retained<AVAssetReaderTrackOutput>,
}

impl Reading {
    fn start(asset: &AVAsset, track: &AVAssetTrack, set: &Settings, from: CMTime) -> Said<Self> {
        unsafe {
            let reader = AVAssetReader::assetReaderWithAsset_error(asset).map_err(|e| trouble(&e))?;
            let output = AVAssetReaderTrackOutput::assetReaderTrackOutputWithTrack_outputSettings(track, Some(set));
            output.setAlwaysCopiesSampleData(false);
            reader.setTimeRange(CMTimeRange::new(from, kCMTimePositiveInfinity));
            reader.addOutput(&output);
            if !reader.startReading() {
                return Err(reader.error().map_or_else(|| Trouble::failed("the video can't be read"), |e| trouble(&e)));
            }
            Ok(Self { reader, output })
        }
    }
    fn next(&self) -> Said<Option<Retained<CMSampleBuffer>>> {
        let b = unsafe { self.output.copyNextSampleBuffer() };
        if b.is_none() && unsafe { self.reader.status() } == AVAssetReaderStatus::Failed {
            return Err(unsafe { self.reader.error() }.map_or_else(|| Trouble::failed("the video can't be read"), |e| trouble(&e)));
        }
        Ok(b)
    }
}

impl Drop for Reading {
    fn drop(&mut self) {
        unsafe { self.reader.cancelReading() };
    }
}

pub struct Reader {
    asset: Retained<AVURLAsset>,
    video: Retained<AVAssetTrack>,
    audio: Option<Retained<AVAssetTrack>>,
    info: Info,
    pictures: Option<Reading>,
    heard: Option<Reading>,
    /// Sound that has been read but not asked for yet.
    rest: Vec<Sample>,
    /// The first sample to be given.
    from: i64,
}

impl Reader {
    /// Gives only the pictures or only the sound.
    pub fn open(file: &Path, sound: bool) -> Said<Self> {
        let bad = || Trouble::failed("not a video");
        autoreleasepool(|_| unsafe {
            if !file.is_file() {
                return Err(bad());
            }
            let asset = AVURLAsset::URLAssetWithURL_options(&*url(file)?, None);
            #[allow(deprecated)] // The new ones only answer later.
            let of = |kind: &AVMediaType| asset.tracksWithMediaType(kind).firstObject();
            let video = of(AVMediaTypeVideo.expect("AVFoundation")).ok_or_else(bad)?;
            let audio = of(audio());
            #[allow(deprecated)]
            let (size, time) = (video.naturalSize(), video.timeRange());
            let pictures = (time.duration.seconds() * f64::from(FPS)).round().max(0.0) as u64;
            let info = Info { w: size.width as u32, h: size.height as u32, pictures, sound: audio.is_some() };
            let audio = audio.filter(|_| sound);
            Ok(Self { asset, video, audio, info, pictures: None, heard: None, rest: Vec::new(), from: 0 })
        })
    }

    pub fn info(&self) -> Info {
        self.info
    }

    /// The next picture and the next sound will be from here.
    pub fn seek(&mut self, picture: u64) -> Said<()> {
        let set = unsafe { settings(&[(cf(kCVPixelBufferPixelFormatTypeKey), n(kCVPixelFormatType_32BGRA))]) };
        let at = |v: i64, of: u32| unsafe { CMTime::new(v, of as i32) };
        self.rest.clear();
        self.from = picture as i64 * i64::from(RATE / FPS);
        self.heard = match &self.audio {
            Some(a) => Some(Reading::start(&self.asset, a, &pcm(2), at(self.from, RATE))?),
            None => {
                self.pictures = Some(Reading::start(&self.asset, &self.video, &set, at(picture as i64, FPS))?);
                None
            }
        };
        Ok(())
    }

    /// Gives the next picture with its number; `false`: there are no more.
    pub fn next(&mut self, f: &mut dyn FnMut(u64, &Shot)) -> Said<bool> {
        if self.pictures.is_none() {
            self.seek(0)?;
        }
        let Some(reading) = &self.pictures else { return Ok(false) };
        autoreleasepool(|_| loop {
            let Some(b) = reading.next()? else { return Ok(false) };
            unsafe {
                let Some(p) = b.image_buffer() else { continue };
                let number = (b.presentation_time_stamp().seconds() * f64::from(FPS)).round().max(0.0) as u64;
                if CVPixelBufferLockBaseAddress(&p, CVPixelBufferLockFlags::ReadOnly) != 0 {
                    return Err(Trouble::failed("a picture can't be read"));
                }
                let (w, h, stride) = (CVPixelBufferGetWidth(&p), CVPixelBufferGetHeight(&p), CVPixelBufferGetBytesPerRow(&p));
                f(number, &Shot { w, h, stride, data: std::slice::from_raw_parts(CVPixelBufferGetBaseAddress(&p).cast(), stride * h) });
                CVPixelBufferUnlockBaseAddress(&p, CVPixelBufferLockFlags::ReadOnly);
            }
            return Ok(true);
        })
    }

    /// The next `count` samples; silence after the end.
    pub fn sound(&mut self, count: usize) -> Said<Vec<Sample>> {
        while self.rest.len() < count {
            let next = match &self.heard {
                Some(r) => autoreleasepool(|_| -> Said<_> { Ok(r.next()?.map(|b| (unsafe { b.presentation_time_stamp().seconds() }, samples(&b).unwrap_or_default()))) })?,
                None => None,
            };
            let Some((at, piece)) = next else {
                self.heard = None;
                self.rest.resize(count, [0.0; 2]);
                break;
            };
            // It may begin a little earlier than asked.
            let early = (self.from - (at * f64::from(RATE)).round() as i64).max(0) as usize;
            self.rest.extend(piece.iter().skip(early));
            self.from = i64::MIN / 2;
        }
        Ok(self.rest.drain(..count).collect())
    }
}

//! Writing and reading MP4.

use std::path::Path;
use std::time::{Duration, Instant};

use windows::core::GUID;
use windows::Win32::Media::MediaFoundation::*;
use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;

use super::foundation::{self, bytes, Foundation};
use super::wide;
use crate::pixels::{from_nv12, to_nv12, Sheet, Shot};
use crate::track::Sample;
use crate::{Info, Said, Trouble, FPS, RATE};

/// The system counts in this many parts of a second.
const TICKS: i64 = 10_000_000;
/// This much may wait for the encoder.
const WAITING: u32 = 96 << 20;

fn ticks(picture: u64) -> i64 {
    picture as i64 * TICKS / i64::from(FPS)
}

pub struct Writer {
    mf: &'static Foundation,
    writer: IMFSinkWriter,
    video: u32,
    sound: Option<u32>,
    w: usize,
    h: usize,
    /// Where it is drawn, and what the encoder gets of it.
    sheet: Vec<u8>,
    now: Option<IMFMediaBuffer>,
    heard: i64,
}

impl Writer {
    pub fn create(file: &Path, (w, h): (u32, u32), bits: u32, sound: bool, _live: bool) -> Said<Self> {
        let _ = std::fs::remove_file(file);
        // Not every encoder of every card takes every wish; the system's own one always does.
        Self::open(file, (w, h), bits, sound, true).or_else(|_| Self::open(file, (w, h), bits, sound, false)).inspect_err(|_| {
            let _ = std::fs::remove_file(file);
        })
    }

    fn open(file: &Path, (w, h): (u32, u32), bits: u32, sound: bool, card: bool) -> Said<Self> {
        let mf = foundation::get()?;
        let picture = |sub: GUID, more: &[(GUID, u32)]| {
            let same = [
                (MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive.0 as u32),
                (MF_MT_VIDEO_PRIMARIES, MFVideoPrimaries_BT709.0 as u32),
                (MF_MT_TRANSFER_FUNCTION, MFVideoTransFunc_sRGB.0 as u32),
                (MF_MT_YUV_MATRIX, MFVideoTransferMatrix_BT709.0 as u32),
                (MF_MT_VIDEO_NOMINAL_RANGE, MFNominalRange_16_235.0 as u32),
            ];
            let pairs = [(MF_MT_FRAME_SIZE, w, h), (MF_MT_FRAME_RATE, FPS, 1), (MF_MT_PIXEL_ASPECT_RATIO, 1, 1)];
            mf.kind(MFMediaType_Video, sub, &[&same[..], more].concat(), &pairs)
        };
        unsafe {
            let how = mf.attributes()?;
            how.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, card.into())?;
            how.SetUINT32(&MF_SINK_WRITER_DISABLE_THROTTLING, 1)?;
            // Otherwise the end of the file's name would tell it.
            how.SetGUID(&MF_TRANSCODE_CONTAINERTYPE, &MFTranscodeContainerType_MPEG4)?;
            let writer = mf.writer(&wide(file), &how)?;
            let wanted = [(MF_MT_AVG_BITRATE, bits), (MF_MT_MPEG2_PROFILE, eAVEncH264VProfile_High.0 as u32), (MF_MT_MAX_KEYFRAME_SPACING, FPS)];
            let video = writer.AddStream(&picture(MFVideoFormat_H264, &wanted)?)?;
            let encoder = mf.attributes()?;
            encoder.SetUINT32(&CODECAPI_AVEncMPVGOPSize, FPS)?;
            encoder.SetUINT32(&CODECAPI_AVEncMPVDefaultBPictureCount, 0)?;
            encoder.SetUINT32(&CODECAPI_AVEncCommonRateControlMode, eAVEncCommonRateControlMode_UnconstrainedVBR.0 as u32)?;
            encoder.SetUINT32(&CODECAPI_AVEncCommonMeanBitRate, bits)?;
            let plain = picture(MFVideoFormat_NV12, &[(MF_MT_DEFAULT_STRIDE, w)])?;
            writer.SetInputMediaType(video, &plain, &encoder).or_else(|_| writer.SetInputMediaType(video, &plain, None))?;
            let sound = if sound {
                let about = |sub: GUID, bytes: u32, more: &[(GUID, u32)]| {
                    let same = [
                        (MF_MT_AUDIO_BITS_PER_SAMPLE, 16),
                        (MF_MT_AUDIO_SAMPLES_PER_SECOND, RATE),
                        (MF_MT_AUDIO_NUM_CHANNELS, 2),
                        (MF_MT_AUDIO_AVG_BYTES_PER_SECOND, bytes),
                    ];
                    mf.kind(MFMediaType_Audio, sub, &[&same[..], more].concat(), &[])
                };
                let n = writer.AddStream(&about(MFAudioFormat_AAC, 20_000, &[])?)?;
                writer.SetInputMediaType(n, &about(MFAudioFormat_PCM, RATE * 4, &[(MF_MT_AUDIO_BLOCK_ALIGNMENT, 4), (MF_MT_ALL_SAMPLES_INDEPENDENT, 1)])?, None)?;
                Some(n)
            } else {
                None
            };
            writer.BeginWriting()?;
            let (w, h) = (w as usize, h as usize);
            Ok(Self { mf, writer, video, sound, w, h, sheet: vec![0; w * h * 4], now: None, heard: 0 })
        }
    }

    /// The next pictures will look like this.
    pub fn draw(&mut self, f: &mut dyn FnMut(&mut Sheet)) -> Said<()> {
        let (w, h) = (self.w, self.h);
        f(&mut Sheet { w, h, stride: w * 4, data: &mut self.sheet });
        let size = w * h * 3 / 2;
        let b = self.mf.memory(size)?;
        bytes(&b, |out| to_nv12(&Shot { w, h, stride: w * 4, data: &self.sheet }, &mut out[..size]))?;
        unsafe { b.SetCurrentLength(size as u32) }?;
        self.now = Some(b);
        Ok(())
    }

    fn give(&self, stream: u32, b: &IMFMediaBuffer, from: i64, to: i64) -> Said<()> {
        unsafe {
            let s = self.mf.sample()?;
            s.AddBuffer(b)?;
            s.SetSampleTime(from)?;
            s.SetSampleDuration(to - from)?;
            self.writer.WriteSample(stream, &s)?;
        }
        Ok(())
    }

    /// Writes it as the picture of this number.
    pub fn picture(&mut self, number: u64) -> Said<()> {
        let b = self.now.as_ref().ok_or_else(|| Trouble::failed("nothing is drawn"))?;
        self.give(self.video, b, ticks(number), ticks(number + 1))?;
        // The encoder may be slower than what it is given.
        let from = Instant::now();
        loop {
            let mut s = MF_SINK_WRITER_STATISTICS { cb: size_of::<MF_SINK_WRITER_STATISTICS>() as u32, ..Default::default() };
            if unsafe { self.writer.GetStatistics(self.video, &mut s) }.is_err() || s.dwByteCountQueued < WAITING {
                return Ok(());
            }
            if from.elapsed() > Duration::from_secs(20) {
                return Err(Trouble::failed("the encoder does not answer"));
            }
            std::thread::sleep(Duration::from_millis(2));
        }
    }

    /// The sound that follows what was given before.
    pub fn sound(&mut self, piece: Vec<Sample>) -> Said<()> {
        let Some(stream) = self.sound else { return Ok(()) };
        if piece.is_empty() {
            return Ok(());
        }
        let b = self.mf.memory(piece.len() * 4)?;
        bytes(&b, |out| {
            for (o, s) in out.chunks_exact_mut(2).zip(piece.iter().flatten()) {
                o.copy_from_slice(&((s * 32767.0).round() as i16).to_le_bytes());
            }
        })?;
        unsafe { b.SetCurrentLength(piece.len() as u32 * 4) }?;
        let at = |n: i64| n * TICKS / i64::from(RATE);
        let from = self.heard;
        self.heard += piece.len() as i64;
        self.give(stream, &b, at(from), at(self.heard))
    }

    /// No more sound comes: the pictures don't have to wait for it any longer.
    pub fn sound_ends(&mut self) -> Said<()> {
        if let Some(s) = self.sound.take() {
            unsafe { self.writer.NotifyEndOfSegment(s) }?;
        }
        Ok(())
    }

    pub fn finish(self, _pictures: u64) -> Said<()> {
        unsafe { self.writer.Finalize() }?;
        Ok(())
    }
}

pub struct Reader {
    reader: IMFSourceReader,
    sound: bool,
    info: Info,
    /// How the pictures lie in the memory: bytes in a row, rows, and where what is seen begins.
    stride: usize,
    rows: usize,
    left: usize,
    top: usize,
    out: Vec<u8>,
    /// Pictures before this one are only read because the next ones need them.
    wanted: u64,
    /// Sound that has been read but not asked for yet, and the first sample to be given.
    rest: Vec<Sample>,
    from: i64,
    ended: bool,
}

const VIDEO: u32 = MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32;
const AUDIO: u32 = MF_SOURCE_READER_FIRST_AUDIO_STREAM.0 as u32;

impl Reader {
    /// Gives only the pictures or only the sound.
    pub fn open(file: &Path, sound: bool) -> Said<Self> {
        let mf = foundation::get()?;
        if !file.is_file() {
            return Err(Trouble::failed("not a video"));
        }
        unsafe {
            let reader = mf.reader(&wide(file))?;
            let size = reader.GetNativeMediaType(VIDEO, 0)?.GetUINT64(&MF_MT_FRAME_SIZE)?;
            let has_sound = reader.GetNativeMediaType(AUDIO, 0).is_ok();
            let long = reader.GetPresentationAttribute(MF_SOURCE_READER_MEDIASOURCE.0 as u32, &MF_PD_DURATION)?;
            let long = u64::try_from(&long).map_err(Trouble::from)?;
            // The sound may end a little after the last picture.
            let pictures = (long as f64 / TICKS as f64 * f64::from(FPS) + 0.05).floor() as u64;
            let info = Info { w: (size >> 32) as u32, h: size as u32, pictures, sound: has_sound };
            reader.SetStreamSelection(MF_SOURCE_READER_ALL_STREAMS.0 as u32, false)?;
            if !sound {
                reader.SetStreamSelection(VIDEO, true)?;
                reader.SetCurrentMediaType(VIDEO, None, &mf.kind(MFMediaType_Video, MFVideoFormat_NV12, &[], &[])?)?;
            } else if has_sound {
                reader.SetStreamSelection(AUDIO, true)?;
                let about = [
                    (MF_MT_AUDIO_BITS_PER_SAMPLE, 32),
                    (MF_MT_AUDIO_SAMPLES_PER_SECOND, RATE),
                    (MF_MT_AUDIO_NUM_CHANNELS, 2),
                    (MF_MT_AUDIO_BLOCK_ALIGNMENT, 8),
                    (MF_MT_AUDIO_AVG_BYTES_PER_SECOND, RATE * 8),
                ];
                reader.SetCurrentMediaType(AUDIO, None, &mf.kind(MFMediaType_Audio, MFAudioFormat_Float, &about, &[])?)?;
            }
            let (w, h) = (info.w as usize, info.h as usize);
            let mut me = Self { reader, sound, info, stride: w, rows: h, left: 0, top: 0, out: Vec::new(), wanted: 0, rest: Vec::new(), from: 0, ended: sound && !has_sound };
            if !sound {
                me.layout()?;
            }
            Ok(me)
        }
    }

    /// Encoders round the size up to whole blocks: the system tells which part is meant to be seen.
    fn layout(&mut self) -> Said<()> {
        unsafe {
            let t = self.reader.GetCurrentMediaType(VIDEO)?;
            let size = t.GetUINT64(&MF_MT_FRAME_SIZE)?;
            (self.stride, self.rows) = ((size >> 32) as usize, size as u32 as usize);
            if let Ok(s) = t.GetUINT32(&MF_MT_DEFAULT_STRIDE) {
                self.stride = (s as i32).unsigned_abs() as usize;
            }
            let mut a = MFVideoArea::default();
            let raw = std::slice::from_raw_parts_mut((&raw mut a).cast::<u8>(), size_of::<MFVideoArea>());
            if t.GetBlob(&MF_MT_MINIMUM_DISPLAY_APERTURE, raw, None).is_ok() {
                (self.left, self.top) = (a.OffsetX.value.max(0) as usize & !1, a.OffsetY.value.max(0) as usize & !1);
                (self.info.w, self.info.h) = (a.Area.cx as u32, a.Area.cy as u32);
            }
        }
        Ok(())
    }

    pub fn info(&self) -> Info {
        self.info
    }

    /// The next picture and the next sound will be from here.
    pub fn seek(&mut self, picture: u64) -> Said<()> {
        // A little before it, so that rounding does not skip it.
        let at = PROPVARIANT::from((ticks(picture) - 1000).max(0));
        unsafe { self.reader.SetCurrentPosition(&GUID::zeroed(), &at) }?;
        self.wanted = picture;
        self.rest.clear();
        self.from = picture as i64 * i64::from(RATE / FPS);
        self.ended = self.sound && !self.info.sound;
        Ok(())
    }

    /// `None`: there is no more. Otherwise its time and what is in it.
    fn read(&mut self, stream: u32) -> Said<Option<(i64, IMFMediaBuffer)>> {
        loop {
            let (mut flags, mut time, mut sample) = (0u32, 0i64, None);
            unsafe { self.reader.ReadSample(stream, 0, None, Some(&mut flags), Some(&mut time), Some(&mut sample)) }?;
            if flags & MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED.0 as u32 != 0 && stream == VIDEO {
                self.layout()?;
            }
            if let Some(s) = sample {
                return Ok(Some((time, unsafe { s.ConvertToContiguousBuffer() }?)));
            }
            if flags & (MF_SOURCE_READERF_ENDOFSTREAM.0 | MF_SOURCE_READERF_ERROR.0) as u32 != 0 {
                return Ok(None);
            }
        }
    }

    /// Gives the next picture with its number; `false`: there are no more.
    pub fn next(&mut self, f: &mut dyn FnMut(u64, &Shot)) -> Said<bool> {
        loop {
            let Some((time, b)) = self.read(VIDEO)? else { return Ok(false) };
            let number = (time as f64 * f64::from(FPS) / TICKS as f64).round().max(0.0) as u64;
            if number < self.wanted {
                continue;
            }
            let (w, h, stride) = (self.info.w as usize, self.info.h as usize, self.stride);
            let (left, top) = (self.left, self.top);
            self.out.resize(w * h * 4, 0);
            let out = &mut self.out;
            let whole = bytes(&b, |data| {
                // The rows of the colours follow all rows of the brightness, however many those are.
                let rows = (data.len() * 2 / 3 / stride).max(self.rows);
                if data.len() < stride * rows * 3 / 2 || rows < top + h {
                    return false;
                }
                let (light, color) = data.split_at(stride * rows);
                from_nv12(&light[top * stride + left..], &color[top / 2 * stride + left..], stride, w, h, out);
                true
            })?;
            if !whole {
                return Err(Trouble::failed("a picture can't be read"));
            }
            f(number, &Shot { w, h, stride: w * 4, data: &self.out });
            return Ok(true);
        }
    }

    /// The next `count` samples; silence after the end.
    pub fn sound(&mut self, count: usize) -> Said<Vec<Sample>> {
        while self.rest.len() < count {
            let next = if self.ended { None } else { self.read(AUDIO)? };
            let Some((time, b)) = next else {
                self.ended = true;
                self.rest.resize(count, [0.0; 2]);
                break;
            };
            let at = (time as f64 * f64::from(RATE) / TICKS as f64).round() as i64;
            let early = (self.from - at).max(0) as usize;
            let rest = &mut self.rest;
            let n = bytes(&b, |data| {
                let one = |b: &[u8]| f32::from_le_bytes([b[0], b[1], b[2], b[3]]);
                rest.extend(data.chunks_exact(8).skip(early).map(|s| [one(&s[..4]), one(&s[4..])]));
                data.len() / 8
            })?;
            // If the whole piece was too early, the next one may be as well.
            self.from = if early > n { self.from } else { i64::MIN / 2 };
        }
        Ok(self.rest.drain(..count).collect())
    }
}

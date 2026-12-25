//! A system without recording: the crate is still built and its tests run there.

use std::path::Path;
use std::sync::Arc;

use crate::pixels::{Sheet, Shot};
use crate::record::{Eye, Hears, Options, Source};
use crate::track::{Ear, Sample};
use crate::{Info, Microphone, Said, Target, Trouble};

fn no<T>() -> Said<T> {
    Err(Trouble::failed("only on a Mac and on Windows"))
}

pub fn able() -> bool {
    false
}
pub fn microphone() -> Microphone {
    Microphone::None
}
pub fn ask_microphone() -> bool {
    false
}
pub fn pressed() -> Option<(f64, f64)> {
    None
}
pub fn free_space(_: &Path) -> Option<u64> {
    None
}
pub fn eye(_: &Target, _: (u32, u32), _: &Options) -> Said<Box<dyn Eye>> {
    no()
}
pub fn listen(_: Source, _: Arc<Ear>) -> Said<Box<dyn Hears>> {
    no()
}

pub struct Writer;
impl Writer {
    pub fn create(_: &Path, _: (u32, u32), _: u32, _: bool, _: bool) -> Said<Self> {
        no()
    }
    pub fn draw(&mut self, _: &mut dyn FnMut(&mut Sheet)) -> Said<()> {
        no()
    }
    pub fn picture(&mut self, _: u64) -> Said<()> {
        no()
    }
    pub fn sound(&mut self, _: Vec<Sample>) -> Said<()> {
        no()
    }
    pub fn sound_ends(&mut self) -> Said<()> {
        no()
    }
    pub fn finish(self, _: u64) -> Said<()> {
        no()
    }
}

pub struct Reader;
impl Reader {
    pub fn open(_: &Path, _: bool) -> Said<Self> {
        no()
    }
    pub fn info(&self) -> Info {
        Info { w: 0, h: 0, pictures: 0, sound: false }
    }
    pub fn seek(&mut self, _: u64) -> Said<()> {
        no()
    }
    pub fn next(&mut self, _: &mut dyn FnMut(u64, &Shot)) -> Said<bool> {
        no()
    }
    pub fn sound(&mut self, _: usize) -> Said<Vec<Sample>> {
        no()
    }
}

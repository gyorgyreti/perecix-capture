use std::path::{Path, PathBuf};
use std::{env, fs};

/// Every file of the built Chrome extension (`npm run build` makes it) gets into the program: see `src/extension.rs`.
fn extension() {
    let root = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap()).join("../extension/dist");
    println!("cargo:rerun-if-changed={}", root.display());
    let mut files = Vec::new();
    walk(&root, "", &mut files);
    // The manifest is written last: once it is there, everything is.
    files.sort_by_key(|(name, _)| (name == "manifest.json", name.clone()));
    assert!(files.last().is_some_and(|f| f.0 == "manifest.json"), "the Chrome extension is not built yet: run `npm run build` in app");
    let list: String = files.iter().map(|(name, path)| format!("    ({name:?}, include_bytes!({path:?})),\n")).collect();
    let to = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("extension.rs");
    fs::write(to, format!("const FILES: &[(&str, &[u8])] = &[\n{list}];\n")).unwrap();
}

fn walk(dir: &Path, before: &str, files: &mut Vec<(String, PathBuf)>) {
    for f in fs::read_dir(dir).into_iter().flatten().flatten() {
        let name = format!("{before}{}", f.file_name().to_string_lossy());
        if f.path().is_dir() {
            walk(&f.path(), &format!("{name}/"), files);
        } else if !name.ends_with(".DS_Store") {
            files.push((name, f.path()));
        }
    }
}

fn main() {
    extension();
    tauri_build::build()
}

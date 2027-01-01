//! Perecix Capture: pictures of the screen, with an editor. The app lives in the tray (on a Mac in the menu bar).

mod capture;
mod commands;
#[cfg(feature = "drive")]
mod drive;
mod extension;
mod film;
mod files;
mod hotkeys;
mod i18n;
mod menus;
mod native;
mod settings;
mod state;
mod tab;
mod video;
mod windows;

use std::path::PathBuf;

use percent_encoding::percent_decode_str;
use perecix_desktop::{autostart, updater};
use tauri::http::{header, Response, StatusCode};
use tauri::{AppHandle, Manager};

use crate::settings::Settings;
use crate::state::App;

/// The app's name among the programs that start with the system: the one the uninstaller deletes (productName).
const NAME: &str = "Perecix Capture";

/// Files the Mac asks to open while the app is still starting: they come before `setup`.
#[cfg(target_os = "macos")]
static EARLY: parking_lot::Mutex<Vec<PathBuf>> = parking_lot::Mutex::new(Vec::new());

/// A `.pcapture` file started from the system's file manager.
fn opened(app: &AppHandle, args: impl IntoIterator<Item = PathBuf>) -> bool {
    let file = args.into_iter().find(|p| p.is_absolute() && p.extension().is_some_and(|e| e.eq_ignore_ascii_case(capture_core::EXTENSION)));
    if let Some(p) = &file {
        windows::open_main(app, "editor", Some(p.to_string_lossy().into_owned()));
    }
    file.is_some()
}

/// `capture://localhost/<id of the item>`: the small picture of an item. The parts of a video: see `film.rs`.
fn serve(app: &AppHandle, path: &str, range: Option<&str>) -> Response<Vec<u8>> {
    let id = percent_decode_str(path.trim_start_matches('/')).decode_utf8_lossy().into_owned();
    if let Some(id) = id.strip_prefix("@film/") {
        return film::stream(app, id, range);
    }
    let found = match id.strip_prefix("@frame/") {
        Some(about) => film::frame(app, about).map(|f| f.to_vec()).ok_or(()),
        None => app.state::<App>().library().thumb(&id).map_err(|_| ()),
    };
    let status = if found.is_ok() { StatusCode::OK } else { StatusCode::NOT_FOUND };
    Response::builder().status(status).header(header::CONTENT_TYPE, "image/png").header(header::CACHE_CONTROL, "max-age=3600").body(found.unwrap_or_default()).unwrap_or_default()
}

/// Print Screen does not come here: started quietly the app has no window to say it in, so the first time it opens one.
fn tell_once(app: &AppHandle, quiet: bool) {
    let st = app.state::<App>();
    let s = st.settings.lock().clone();
    let held = s.hotkey("area") == settings::PRINT_SCREEN && st.taken.lock().iter().any(|a| a == "area");
    if s.told || !(held || hotkeys::snipping(&s)) {
        return;
    }
    if quiet {
        windows::open_main(app, "settings", None);
    }
    let _ = state::change(app, |s| s.told = true);
}

pub fn run() {
    let mut context = tauri::generate_context!();
    if std::env::var_os("PERECIX_CAPTURE_DATA").is_some() {
        // Tested beside the user's own running copy: the two must not take each other for a second start.
        context.config_mut().identifier += ".test";
    }
    let builder = tauri::Builder::default();
    #[cfg(not(windows))]
    let builder = builder.plugin(autostart::plugin(NAME));
    builder
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if !opened(app, args.into_iter().skip(1).map(PathBuf::from)) {
                windows::open_main(app, "library", None);
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .register_asynchronous_uri_scheme_protocol("capture", |ctx, request, answer| {
            let (app, path) = (ctx.app_handle().clone(), request.uri().path().to_string());
            let range = request.headers().get(header::RANGE).and_then(|r| r.to_str().ok()).map(String::from);
            tauri::async_runtime::spawn_blocking(move || answer.respond(serve(&app, &path, range.as_deref())));
        })
        .on_menu_event(|app, ev| menus::on_event(app, ev.id().as_ref()))
        .setup(|app| {
            let h = app.handle().clone();
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            // For tests: another folder, so that they never touch the user's pictures and settings.
            let test = std::env::var_os("PERECIX_CAPTURE_DATA").map(PathBuf::from);
            let data_dir = test.or_else(|| app.path().data_dir().map(|d| d.join("Perecix Capture")).ok()).unwrap_or_default();
            std::fs::create_dir_all(&data_dir)?;
            let settings = Settings::load(&data_dir.join("settings.json"));
            app.manage(App::new(&h, data_dir, settings));
            app.manage(updater::Pending::default());
            let _ = std::fs::remove_dir_all(files::drag_dir(&h));
            hotkeys::register(&h);
            hotkeys::watch(&h);
            menus::build(&h)?;
            #[cfg(feature = "drive")]
            drive::start(&h);
            updater::spawn(h.clone());
            tab::start(&h)?;

            let args: Vec<PathBuf> = std::env::args_os().skip(1).map(PathBuf::from).collect();
            #[cfg(target_os = "macos")]
            let args = [args, std::mem::take(&mut *EARLY.lock())].concat();
            let quiet = args.iter().any(|a| a.as_os_str() == autostart::ARG);
            if !opened(&h, args) && !quiet {
                windows::open_main(&h, if capture_screen::allowed() { "library" } else { "settings" }, None);
            }
            tell_once(&h, quiet);
            std::thread::spawn(move || {
                windows::prepare_overlays(&h, capture_screen::monitors().len());
                video::recover(&h);
                extension::refresh(&h);
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_info,
            commands::set_settings,
            commands::hotkey_ok,
            commands::pause_hotkeys,
            commands::keyboard_settings,
            commands::choose_folder,
            commands::open_folder,
            commands::sample_name,
            commands::get_autostart,
            commands::set_autostart,
            commands::fonts,
            commands::permission,
            commands::permission_settings,
            commands::permission_repair,
            commands::restart,
            commands::quit,
            commands::capture,
            commands::capture_begin,
            commands::capture_frame,
            commands::capture_painted,
            commands::capture_choose,
            commands::countdown_left,
            commands::capture_cancel,
            commands::video_view,
            commands::video_level,
            commands::video_fit,
            commands::video_microphone,
            commands::video_begin,
            commands::video_pause,
            commands::video_finish,
            commands::video_discard,
            commands::video_cancel,
            commands::film_store,
            commands::film_save,
            commands::film_stop,
            commands::film_show,
            commands::film_copy,
            commands::film_open,
            commands::film_picture,
            commands::film_folder,
            commands::start_view,
            commands::ready,
            commands::open_view,
            commands::preview_item,
            commands::preview_close,
            commands::notes_page,
            commands::extension,
            commands::extension_unpack,
            commands::extension_show,
            tab::tab_look,
            tab::tab_drag_start,
            tab::tab_drag_end,
            tab::tab_toggle,
            tab::tab_close,
            tab::tab_height,
            tab::tab_capture,
            commands::items,
            commands::item_get,
            commands::item_open,
            commands::item_asset,
            commands::item_add,
            commands::item_part,
            commands::item_store,
            commands::item_rename,
            commands::item_trash,
            commands::item_show,
            commands::save_file,
            commands::copy_picture,
            commands::copy_text,
            commands::pasted,
            commands::pasted_picture,
            commands::print,
            commands::drag_prepare,
            commands::drag_out,
            commands::update_check,
            commands::update_pending,
            commands::update_install,
        ])
        .build(context)
        .expect("Perecix Capture did not start")
        .run(|app, ev| match ev {
            // Closing the windows does not quit: the app goes on running in the tray.
            tauri::RunEvent::ExitRequested { api, code: None, .. } => api.prevent_exit(),
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen { .. } => windows::open_main(app, "library", None),
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Opened { urls } => {
                let files: Vec<PathBuf> = urls.iter().filter_map(|u| u.to_file_path().ok()).collect();
                if app.try_state::<App>().is_some() {
                    opened(app, files);
                } else {
                    EARLY.lock().extend(files);
                }
            }
            _ => {
                let _ = app;
            }
        });
}

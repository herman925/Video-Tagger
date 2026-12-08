#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod csv_file;
mod interface_language;
mod session_file;
mod youtube;

use std::{fs, io::{self, Read, Write}, path::{Path, PathBuf}, sync::atomic::{AtomicBool, Ordering}};
use tauri::{Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, webview::NewWindowResponse};

const MAX_SPREADSHEET_BYTES: usize = 32 * 1024 * 1024;
const MAX_PREF_BYTES: u64 = 256 * 1024;

struct Destinations {
    default: PathBuf,
    prefs: PathBuf,
    busy: AtomicBool,
}

struct Busy<'a>(&'a AtomicBool);
impl Drop for Busy<'_> {
    fn drop(&mut self) { self.0.store(false, Ordering::Release); }
}

impl Destinations {
    fn begin(&self) -> Result<Busy<'_>, String> {
        self.busy.compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed)
            .map(|_| Busy(&self.busy)).map_err(|_| "A spreadsheet operation is already running.".into())
    }
}

fn settings_error(e: impl std::fmt::Display) -> String {
    format!("Could not read or update the spreadsheet folder setting: {e}. Try Use default folder or check your app settings permissions.")
}

fn custom_folder(prefs: &Path) -> Result<Option<PathBuf>, String> {
    let file = match fs::File::open(prefs) {
        Ok(file) => file,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(settings_error(e)),
    };
    let mut bytes = Vec::new();
    file.take(MAX_PREF_BYTES + 1).read_to_end(&mut bytes).map_err(settings_error)?;
    if bytes.len() as u64 > MAX_PREF_BYTES { return Err(settings_error("setting is too large")); }
    let path: PathBuf = serde_json::from_slice(&bytes).map_err(settings_error)?;
    if !csv_file::valid_folder(&path) { return Err(settings_error("invalid folder")); }
    Ok(Some(path))
}

fn remember(prefs: &Path, path: &Path) -> Result<(), String> {
    let parent = prefs.parent().ok_or_else(|| settings_error("no settings directory"))?;
    fs::create_dir_all(parent).map_err(settings_error)?;
    let mut temp = tempfile::NamedTempFile::new_in(parent).map_err(settings_error)?;
    serde_json::to_writer(&mut temp, path).map_err(settings_error)?;
    temp.flush().map_err(settings_error)?;
    temp.as_file().sync_all().map_err(settings_error)?;
    temp.persist(prefs).map_err(settings_error)?;
    Ok(())
}

async fn io_task<T: Send + 'static>(job: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(job).await.map_err(|_| "The spreadsheet operation stopped unexpectedly. Check the destination before retrying.".to_string())?
}

#[tauri::command]
async fn csv_folder(state: State<'_, Destinations>) -> Result<PathBuf, String> {
    let (prefs, default) = (state.prefs.clone(), state.default.clone());
    io_task(move || Ok(custom_folder(&prefs)?.unwrap_or(default))).await
}

#[tauri::command]
async fn reset_csv_folder(state: State<'_, Destinations>) -> Result<PathBuf, String> {
    let _busy = state.begin()?;
    let (prefs, default) = (state.prefs.clone(), state.default.clone());
    io_task(move || match fs::remove_file(prefs) {
        Ok(()) => Ok(default),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(default),
        Err(e) => Err(settings_error(e)),
    }).await
}

#[tauri::command]
async fn choose_csv_folder(window: WebviewWindow, locale: Option<interface_language::Locale>, state: State<'_, Destinations>) -> Result<Option<PathBuf>, String> {
    let _busy = state.begin()?;
    let (prefs, default) = (state.prefs.clone(), state.default.clone());
    let initial = io_task({
        let prefs = prefs.clone();
        move || {
            let current = custom_folder(&prefs).ok().flatten().unwrap_or(default);
            // Avoid contacting a network share merely to open the picker.
            Ok((matches!(current.components().next(), Some(std::path::Component::Prefix(p))
                if matches!(p.kind(), std::path::Prefix::Disk(_))) && current.is_dir()).then_some(current))
        }
    }).await?;
    let mut picker = rfd::AsyncFileDialog::new().set_parent(&window).set_title(locale.unwrap_or_default().text("Choose the spreadsheet export folder", "選擇試算表匯出資料夾", "选择电子表格导出文件夹"));
    if let Some(initial) = initial { picker = picker.set_directory(initial); }
    let Some(selection) = picker.pick_folder().await else { return Ok(None); };
    let path = selection.path().to_owned();
    if !csv_file::valid_folder(&path) { return Err("Choose an ordinary drive or network share folder.".into()); }
    io_task(move || {
        remember(&prefs, &path)?;
        Ok(Some(path))
    }).await
}

fn spreadsheet_error(format: &str, folder: &Path, error: csv_file::WriteError) -> String {
    match error {
        csv_file::WriteError::DestinationUnavailable => "spreadsheet_destination_unavailable".into(),
        csv_file::WriteError::Unconfirmed(error) => format!(
            "Could not confirm the {format} save in {}: {error}. Check for the file before retrying. Reconnect the drive, check write access and free space, or choose a different folder.",
            folder.display()
        ),
    }
}

#[tauri::command]
async fn export_csv(state: State<'_, Destinations>, stem: String, text: String) -> Result<PathBuf, String> {
    if !text.starts_with('\u{feff}') || text.len() > MAX_SPREADSHEET_BYTES {
        return Err("CSV must be in the app's UTF-8 format and at most 32 MiB. Save the session as JSON if the CSV is too large.".into());
    }
    let _busy = state.begin()?;
    let (prefs, default) = (state.prefs.clone(), state.default.clone());
    io_task(move || {
        let custom = custom_folder(&prefs)?;
        let is_default = custom.is_none();
        let folder = custom.unwrap_or(default);
        csv_file::write_csv(&folder, is_default, &stem, &text)
            .map_err(|error| spreadsheet_error("CSV", &folder, error))
    }).await
}

fn workbook_payload(payload: &[u8]) -> Result<(&str, &[u8]), String> {
    let invalid = || "Invalid Excel workbook payload or workbook exceeds 32 MiB.".to_string();
    let split = payload.iter().take(481).position(|&byte| byte == 0).ok_or_else(invalid)?;
    let stem = std::str::from_utf8(&payload[..split]).map_err(|_| invalid())?;
    let bytes = &payload[split + 1..];
    // The trusted local writer creates a stored ZIP32 workbook; check the format boundary.
    if stem.is_empty() || bytes.len() < 52 || bytes.len() > MAX_SPREADSHEET_BYTES
        || !bytes.starts_with(b"PK\x03\x04") || !bytes[bytes.len()-22..].starts_with(b"PK\x05\x06") {
        return Err(invalid());
    }
    Ok((stem, bytes))
}

#[tauri::command]
async fn export_xlsx(window: WebviewWindow, state: State<'_, Destinations>, request: tauri::ipc::Request<'_>) -> Result<PathBuf, String> {
    if window.label() != "main" { return Err("Only the workbench can export a workbook.".into()); }
    // The custom protocol uses raw bytes; Tauri's postMessage fallback serializes bytes as a JSON array.
    let fallback;
    let payload = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes.as_slice(),
        tauri::ipc::InvokeBody::Json(value) => {
            let array = value.as_array().filter(|a| a.len() <= MAX_SPREADSHEET_BYTES + 481)
                .ok_or("Invalid Excel workbook payload.")?;
            fallback = array.iter().map(|value| value.as_u64().and_then(|n| u8::try_from(n).ok())
                .ok_or("Invalid Excel workbook byte.")).collect::<Result<Vec<_>, _>>()?;
            &fallback
        }
    };
    let (stem, bytes) = workbook_payload(payload)?;
    let (stem, bytes) = (stem.to_owned(), bytes.to_vec());
    let _busy = state.begin()?;
    let (prefs, default) = (state.prefs.clone(), state.default.clone());
    io_task(move || {
        let custom = custom_folder(&prefs)?;
        let is_default = custom.is_none();
        let folder = custom.unwrap_or(default);
        csv_file::write_xlsx(&folder, is_default, &stem, &bytes)
            .map_err(|error| spreadsheet_error("Excel", &folder, error))
    }).await
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![csv_folder, choose_csv_folder, reset_csv_folder, export_csv, export_xlsx,
            session_file::save_session_json,
            youtube::youtube_open, youtube::youtube_snapshot, youtube::youtube_control, youtube::youtube_close])
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed) {
                youtube::shutdown();
            }
        })
        .setup(|app| {
            let home = app.path().home_dir()?;
            app.manage(Destinations {
                default: home.join("Video Tagger").join("Exports"),
                prefs: app.path().app_config_dir()?.join("csv-folder.json"),
                busy: AtomicBool::new(false),
            });
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Video Tagger")
                .inner_size(1240.0, 880.0)
                .min_inner_size(370.0, 460.0)
                .devtools(false)
                .disable_drag_drop_handler()
                .on_navigation(|url| {
                    url.scheme() == "http" && url.host_str() == Some("tauri.localhost")
                        && url.port().is_none() && matches!(url.path(), "/" | "/index.html")
                })
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Video Tagger could not start. Check that the Microsoft Edge WebView2 Evergreen Runtime is installed.");
}

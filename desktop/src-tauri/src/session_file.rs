use std::{
    io::{self, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::WebviewWindow;

const MAX_SESSION_BYTES: usize = 32 * 1024 * 1024;
static SAVING: AtomicBool = AtomicBool::new(false);

fn write_session(path: &Path, text: &str) -> io::Result<PathBuf> {
    let parent = path.parent().filter(|p| super::csv_file::valid_folder(p));
    let name = path.file_name().and_then(|n| n.to_str());
    let json_extension = path.extension().and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("json"));
    let Some(parent) = parent.filter(|_| json_extension && name.is_some_and(|n| !n.contains(':'))) else {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "Choose an ordinary .json file."));
    };
    let mut temp = tempfile::Builder::new().prefix(".video-tagger-session-").suffix(".tmp").tempfile_in(parent)?;
    temp.write_all(text.as_bytes())?;
    temp.as_file().sync_all()?;
    // The Windows Save As dialog confirms replacement before returning an existing path.
    temp.persist(path)?;
    Ok(path.to_owned())
}

fn validate_session(text: &str) -> Result<(), &'static str> {
    use serde_json::Value;
    if text.len() > MAX_SESSION_BYTES {
        return Err("JSON sessions can be at most 32 MiB on Windows.");
    }
    let data: Value = serde_json::from_str(text).map_err(|_| "Invalid Video Tagger session JSON.")?;
    let strings = |value: &Value| value.as_array().is_some_and(|items| items.iter().all(Value::is_string));
    if !data["videoSource"].is_string()
        || !data["vid"].as_str().is_some_and(|vid| !vid.trim().is_empty())
        || !data["tags"].as_array().is_some_and(|tags| tags.iter().all(|tag| {
            tag["start"].is_number() && tag["end"].is_number()
                && (tag["label"].is_string() || strings(&tag["label"]))
                && strings(&tag["languages"]) && tag["remarks"].is_string()
        }))
    {
        return Err("Invalid Video Tagger session JSON.");
    }
    Ok(())
}

#[tauri::command]
pub async fn save_session_json(window: WebviewWindow, filename: String, text: String, locale: Option<super::interface_language::Locale>) -> Result<Option<PathBuf>, String> {
    if window.label() != "main" {
        return Err("Only the workbench can save a session.".into());
    }
    if !filename.ends_with(".json") || filename.encode_utf16().count() > 220
        || filename.chars().any(|c| c.is_control() || "<>:\"/\\|?*".contains(c))
        || !filename.as_bytes().get(..9).is_some_and(|p| p[..8].iter().all(u8::is_ascii_digit) && p[8] == b'_')
    {
        return Err("The suggested session filename is invalid.".into());
    }
    if text.len() > MAX_SESSION_BYTES {
        return Err("JSON sessions can be at most 32 MiB on Windows.".into());
    }

    SAVING.compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed)
        .map_err(|_| "A session save is already running.")?;
    let _busy = super::Busy(&SAVING);
    // rfd does not distinguish dismissal from a dialog error. Neither supplies a path.
    let language = locale.unwrap_or_default();
    let selection = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title(language.text("Save Video Tagger session", "儲存 Video Tagger 工作階段", "保存 Video Tagger 会话"))
        .set_file_name(&filename)
        .add_filter(language.text("Video Tagger session", "Video Tagger 工作階段", "Video Tagger 会话"), &["json"])
        .save_file().await;
    let Some(selection) = selection else { return Ok(None); };
    let path = selection.path().to_owned();

    tauri::async_runtime::spawn_blocking(move || {
        validate_session(&text)?;
        write_session(&path, &text).map(Some).map_err(|err| format!("{err} Check the destination or choose another folder."))
    }).await.map_err(|_| "The session writer stopped unexpectedly. Check the destination before retrying.")?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    const JSON: &str = r#"{"videoSource":"fixture.mp4","vid":"TEST","tags":[{"start":1.2,"end":3,"label":["Test"],"languages":["English"],"remarks":"測試"}]}"#;

    #[test]
    fn session_payload_validation_accepts_both_label_formats_and_rejects_other_content() {
        assert!(validate_session(JSON).is_ok());
        assert!(validate_session(&JSON.replace(r#"["Test"]"#, r#""Test""#)).is_ok());
        assert!(validate_session(&JSON.replace(r#""vid":"TEST""#, r#""vid":"""#)).is_err());
        assert!(validate_session(&JSON.replace(r#""start":1.2"#, r#""start":"invalid""#)).is_err());
        assert!(validate_session("unrelated text").is_err());
    }

    #[test]
    fn writes_exact_json_at_the_selected_path() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("renamed session.JSON");
        let actual = write_session(&path, JSON).unwrap();
        assert_eq!(actual, path);
        assert_eq!(fs::read(&actual).unwrap(), JSON.as_bytes());
    }

    #[test]
    fn missing_folder_and_non_json_destination_are_not_written() {
        let root = tempfile::tempdir().unwrap();
        let missing = root.path().join("missing").join("session.json");
        let not_json = root.path().join("other.txt");
        assert!(write_session(&missing, JSON).is_err());
        assert!(write_session(&not_json, JSON).is_err());
        assert_eq!(fs::read_dir(root.path()).unwrap().count(), 0);
    }

    #[test]
    fn failed_publish_cleans_up_the_temporary_file() {
        let root = tempfile::tempdir().unwrap();
        let directory = root.path().join("session.json");
        fs::create_dir(&directory).unwrap();
        assert!(write_session(&directory, JSON).is_err());
        assert!(directory.is_dir());
        assert_eq!(fs::read_dir(root.path()).unwrap().count(), 1);
    }
}

use super::*;
use std::fs;

const SQL: &[u8] = b"SQLite format 3\0CREATE TABLE visits(CREATE TABLE urls(";
const GPU_INDEX: &[u8] = &[0xc3, 0xca, 0x03, 0xc1, 0, 0, 3, 0];
const GPU_DATA: &[u8] = &[0xc3, 0xca, 0x04, 0xc1, 0, 0, 2, 0];

struct Fixture {
    _tmp: tempfile::TempDir,
    roots: Roots,
}
impl Fixture {
    fn new() -> Self {
        let tmp = tempfile::tempdir().unwrap();
        // Never use the real AppData folders. Use a canonical DOS path in scratch.
        let base = fs::canonicalize(tmp.path()).unwrap();
        let base = PathBuf::from(base.to_str().unwrap().strip_prefix(r"\\?\").unwrap());
        let roots = Roots { roaming: base.join("roaming"), local: base.join("local") };
        Self { _tmp: tmp, roots }
    }
    fn put(&self, path: &Path, data: &[u8]) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, data).unwrap();
    }
    fn profile(&self) -> PathBuf {
        self.roots.local.join(r"EBWebView\Default")
    }
    fn config(&self, custom: &Path) -> PathBuf {
        let path = self.roots.roaming.join("csv-folder.json");
        self.put(&path, &serde_json::to_vec(custom).unwrap());
        path
    }
    fn history(&self) -> PathBuf {
        let path = self.profile().join("History");
        self.put(&path, SQL);
        path
    }
}

#[test]
fn only_explicit_confirmation_deletes_identified_files_and_repeat_is_safe() {
    let f = Fixture::new();
    let history = f.history();
    let config = f.config(&f.roots.local.with_file_name("outside exports"));
    let export = f.roots.local.with_file_name("outside exports").join("tags.csv");
    f.put(&export, b"saved work");
    let unknown = f.profile().join("new component.dat");
    f.put(&unknown, b"unknown data");
    for response in ["", "REMOVE", "no\n", "DELETE \n"] {
        let mut output = Vec::new();
        interact(&f.roots, response != "REMOVE", response.replace("REMOVE", "DELETE\n").as_bytes(), &mut output, || Ok(())).unwrap();
        assert!(String::from_utf8(output).unwrap().contains(&history.display().to_string()));
        assert!(history.exists() && config.exists());
    }
    interact(&f.roots, true, &b"DELETE\r\n"[..], Vec::new(), || Ok(())).unwrap();
    assert!(!history.exists() && !config.exists());
    assert_eq!(fs::read(export).unwrap(), b"saved work");
    assert_eq!(fs::read(unknown).unwrap(), b"unknown data");
    interact(&f.roots, true, &b"DELETE\n"[..], Vec::new(), || Ok(())).unwrap();
}

#[test]
fn custom_inside_either_root_is_protected_and_retained_for_the_next_run() {
    for roaming in [true, false] {
        let f = Fixture::new();
        let root = if roaming { &f.roots.roaming } else { &f.roots.local };
        let dest = root.join("custom");
        let config = f.config(&dest);
        let file = dest.join("capture.csv");
        f.put(&file, b"untouched");
        let history = f.history();
        for _ in 0..2 {
            interact(&f.roots, true, &b"DELETE\n"[..], Vec::new(), || Ok(())).unwrap();
            assert!(config.exists());
            assert_eq!(history.exists(), !roaming);
            assert_eq!(fs::read(&file).unwrap(), b"untouched");
        }
    }
}

#[test]
fn unknown_nested_cache_entries_skip_the_whole_group_but_not_history() {
    let f = Fixture::new();
    let history = f.history();
    let gpu = f.profile().join("GPUCache");
    f.put(&gpu.join("index"), GPU_INDEX);
    f.put(&gpu.join("data_0"), GPU_DATA);
    f.put(&gpu.join(r"someone\saved.json"), b"{}");
    interact(&f.roots, true, &b"DELETE\n"[..], Vec::new(), || Ok(())).unwrap();
    assert!(!history.exists());
    assert_eq!(fs::read(gpu.join("index")).unwrap(), GPU_INDEX);
    assert!(gpu.join(r"someone\saved.json").exists());
}

#[test]
fn locked_files_and_running_application_block_all_deletion() {
    use std::os::windows::fs::OpenOptionsExt;
    let f = Fixture::new();
    let history = f.history();
    let config = f.config(&f.roots.roaming.with_file_name("outside"));
    let guard = fs::OpenOptions::new().read(true).share_mode(0).open(&history).unwrap();
    assert!(interact(&f.roots, true, &b"DELETE\n"[..], Vec::new(), || Ok(())).is_err());
    drop(guard);
    assert!(interact(&f.roots, true, &b"DELETE\n"[..], Vec::new(), || Err(io::Error::other("running"))).is_err());
    assert!(history.exists() && config.exists());
}

#[test]
fn hardlinks_and_alternate_streams_are_not_removed() {
    let f = Fixture::new();
    let history = f.history();
    let target = history.with_file_name("user backup.db");
    fs::hard_link(&history, &target).unwrap();
    interact(&f.roots, true, &b"DELETE\n"[..], Vec::new(), || Ok(())).unwrap();
    assert!(history.exists() && target.exists());
    fs::remove_file(&target).unwrap();
    let stream = history.with_file_name("History:saved-work");
    fs::write(&stream, b"user file stream").unwrap();
    interact(&f.roots, true, &b"DELETE\n"[..], Vec::new(), || Ok(())).unwrap();
    assert_eq!(fs::read(stream).unwrap(), b"user file stream");
}

#[test]
fn malformed_settings_and_unknown_file_contents_fail_closed() {
    let f = Fixture::new();
    let history = f.history();
    f.put(&history, b"Not browser history");
    let cfg = f.roots.roaming.join("csv-folder.json");
    f.put(&cfg, b"{\"my\": \"saved work\"}");
    interact(&f.roots, true, &b"DELETE\n"[..], Vec::new(), || Ok(())).unwrap();
    assert_eq!(fs::read(history).unwrap(), b"Not browser history");
    assert!(cfg.exists());
}

#[test]
fn junction_is_never_followed() {
    let f = Fixture::new();
    let path = f.roots.local.join("EBWebView");
    let other = f.roots.local.with_file_name("outside");
    let export = other.join(r"Default\History");
    f.put(&export, SQL);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let command = format!("mklink /J \"{}\" \"{}\"", path.display(), other.display());
    use std::os::windows::process::CommandExt;
    let result = std::process::Command::new("cmd.exe").args(["/d", "/c"]).raw_arg(&command).output().unwrap();
    assert!(result.status.success(), "{}", String::from_utf8_lossy(&result.stderr));
    let _ = interact(&f.roots, true, &b"DELETE\n"[..], Vec::new(), || Ok(()));
    assert_eq!(fs::read(&export).unwrap(), SQL);
    fs::remove_dir(&path).unwrap(); // Remove only the synthetic junction.
}

#[test]
fn unexpected_known_folder_roots_are_refused() {
    let profile = Path::new(r"C:\Users\Synthetic");
    let roaming = profile.join(r"AppData\Roaming");
    let local = profile.join(r"AppData\Local");
    assert!(windows::validate_roots(profile, &roaming, &local).is_ok());
    assert!(windows::validate_roots(profile, &roaming, Path::new(r"D:\Redirected")).is_err());
    assert!(windows::validate_roots(profile, Path::new(r"\server\share"), &local).is_err());
}

#[test]
fn prior_packaged_webview_synthetic_profile_formats_match_when_available() {
    // Opt-in path is compiled only into the test binary. Copies just the
    // known files from a previous synthetic WebView2 scratch run.
    let Some(profile) = std::env::var_os("VT_TEST_SYNTHETIC_WEBVIEW_PROFILE") else { return; };
    let profile = PathBuf::from(profile);
    let f = Fixture::new();
    for name in ["History", "History-journal", "Preferences", "Secure Preferences", r"GPUCache\index", r"GPUCache\data_0", r"Code Cache\js\index-dir\the-real-index"] {
        f.put(&f.profile().join(name), &fs::read(profile.join(name)).unwrap());
    }
    let mut preview = Vec::new();
    interact(&f.roots, false, &b"DELETE\n"[..], &mut preview, || Ok(())).unwrap();
    let preview = String::from_utf8(preview).unwrap();
    assert!(preview.contains("(7 exact files)"), "{preview}");
    interact(&f.roots, true, &b"DELETE\n"[..], Vec::new(), || Ok(())).unwrap();
    assert!(f.profile().is_dir());
    assert!(!f.profile().join("History").exists());
    assert!(!f.profile().join(r"Code Cache\js\index-dir\the-real-index").exists());
}

#[test]
fn stale_preview_aborts_without_removing_anything() {
    let f = Fixture::new();
    let history = f.history();
    let config = f.config(&f.roots.roaming.with_file_name("first outside folder"));
    let checks = std::cell::Cell::new(0);
    let result = interact(&f.roots, true, &b"DELETE\n"[..], Vec::new(), || {
        checks.set(checks.get() + 1);
        if checks.get() == 2 { f.config(&f.roots.roaming.with_file_name("second outside folder")); }
        Ok(())
    });
    assert!(result.unwrap_err().to_string().contains("changed since preview"));
    assert!(history.exists() && config.exists());
}

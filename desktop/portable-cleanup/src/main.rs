use std::{
    fs::{self, File},
    io::{self, BufRead, Read, Write},
    path::{Path, PathBuf},
};
mod windows;
#[cfg(test)]
mod tests;

const BUNDLE_ID: &str = "com.videotagger.desktop";
const CONTENT_MAX: u64 = 32 * 1024 * 1024;
const GPU_INDEX: &[u8] = &[0xc3, 0xca, 0x03, 0xc1, 0, 0, 3, 0];
const GPU_DATA: &[u8] = &[0xc3, 0xca, 0x04, 0xc1, 0, 0, 2, 0];
const CODE: &[u8] = &[0x30, 0x5c, 0x72, 0xa7, 0x1b, 0x6d, 0xfb, 0xfc];

struct Roots { roaming: PathBuf, local: PathBuf }
struct Target { path: PathBuf, id: [u64; 4], handle: File }
#[derive(Default)]
struct Plan { directories: Vec<(PathBuf, Option<File>)>, targets: Vec<Target>, notes: Vec<String> }

impl Plan {
    fn report_skip(&mut self, path: &Path, reason: impl std::fmt::Display) {
        self.notes.push(format!("Retain {} — {reason}", path.display()));
    }

    // Pin each ancestor against rename/delete without taking ownership of any directory.
    fn directory(&mut self, path: &Path) -> io::Result<bool> {
        if let Some((_, handle)) = self.directories.iter().find(|(p, _)| p == path) {
            return Ok(handle.is_some());
        }
        if let Some(parent) = path.parent() {
            if !self.directory(parent)? { return Ok(false); }
        }
        let handle = windows::open_checked(path, true, false).map_err(|e| at(path, e))?;
        let present = handle.is_some();
        self.directories.push((path.to_owned(), handle));
        Ok(present)
    }

    fn snapshot(&self) -> (Vec<(PathBuf, [u64; 4])>, Vec<String>) {
        (self.targets.iter().map(|t| (t.path.clone(), t.id)).collect(), self.notes.clone())
    }
}

fn at(path: &Path, error: io::Error) -> io::Error {
    io::Error::new(error.kind(), format!("{}: {error}", path.display()))
}

fn open_file(path: &Path, deleting: bool) -> io::Result<Option<Target>> {
    let Some(handle) = windows::open_checked(path, false, deleting).map_err(|e| at(path, e))? else {
        return Ok(None);
    };
    let d = windows::info(&handle).map_err(|e| at(path, e))?;
    let pack = |hi, lo| (u64::from(hi) << 32) | u64::from(lo);
    Ok(Some(Target { path: path.to_owned(), handle, id: [
        u64::from(d.dwVolumeSerialNumber), pack(d.nFileIndexHigh, d.nFileIndexLow),
        pack(d.nFileSizeHigh, d.nFileSizeLow), pack(d.ftLastWriteTime.dwHighDateTime, d.ftLastWriteTime.dwLowDateTime),
    ] }))
}

fn content(file: &File, max: u64) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    file.take(max + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 > max { return Err(windows::unsupported("File exceeds the inspection limit")); }
    Ok(bytes)
}

// Browser output needs both the exact profile-relative path and a format marker.
// Do not follow unknown profile branches, remove directories, or infer ownership
// from the bundle folder name alone. Unknown future formats are retained.
#[derive(Clone, Copy)]
enum Format { History, BrowserPrefs, SecurePrefs, GpuIndex, GpuData, Code, CodeIndex }
impl Format {
    fn accepts(self, bytes: &[u8]) -> bool {
        match self {
            Self::History => bytes.starts_with(b"SQLite format 3\0")
                && [b"CREATE TABLE urls(".as_slice(), b"CREATE TABLE visits("].iter()
                    .all(|needle| bytes.windows(needle.len()).any(|candidate| candidate == *needle)),
            Self::BrowserPrefs => serde_json::from_slice::<serde_json::Value>(bytes).is_ok_and(|v|
                v.get("browser").is_some_and(serde_json::Value::is_object)
                && v.get("profile").is_some_and(serde_json::Value::is_object)
                && v.get("edge").is_some_and(serde_json::Value::is_object)),
            Self::SecurePrefs => serde_json::from_slice::<serde_json::Value>(bytes).is_ok_and(|v|
                v.get("extensions").is_some_and(serde_json::Value::is_object)
                && v.get("protection").is_some_and(serde_json::Value::is_object)),
            Self::GpuIndex => bytes.starts_with(GPU_INDEX),
            Self::GpuData => bytes.starts_with(GPU_DATA),
            Self::Code => bytes.starts_with(CODE),
            Self::CodeIndex => bytes.get(8..16) == Some(b"oy retne"),
        }
    }
}

fn classify(path: &Path, format: Format, deleting: bool) -> io::Result<Option<Target>> {
    let Some(target) = open_file(path, deleting)? else { return Ok(None); };
    // Validate bounded format data, not a filename prefix or MIME extension alone.
    let bytes = content(&target.handle, CONTENT_MAX).map_err(|e| at(path, e))?;
    if !format.accepts(&bytes) { return Err(at(path, windows::unsupported("File format is not positively identified"))); }
    Ok(Some(target))
}

fn exists_forbidden(path: &Path) -> io::Result<bool> {
    match fs::symlink_metadata(path) {
        Ok(_) => Ok(true),
        Err(e) if matches!(e.raw_os_error(), Some(2 | 3)) => Ok(false),
        Err(e) => Err(at(path, e)),
    }
}

fn entries(path: &Path) -> io::Result<Vec<PathBuf>> {
    let mut out = Vec::new();
    for entry in fs::read_dir(path).map_err(|e| at(path, e))? {
        if out.len() == 4096 { return Err(windows::unsupported("Too many entries to inspect safely")); }
        out.push(entry.map_err(|e| at(path, e))?.path());
    }
    out.sort();
    Ok(out)
}

fn try_group(plan: &mut Plan, path: &Path, job: impl FnOnce(&mut Plan) -> io::Result<Vec<Target>>) -> io::Result<()> {
    match job(plan) {
        Ok(found) => { plan.targets.extend(found); Ok(()) }
        Err(e) if e.kind() == io::ErrorKind::Unsupported => { plan.report_skip(path, e); Ok(()) }
        Err(e) => Err(e),
    }
}

fn caches(plan: &mut Plan, profile: &Path, deleting: bool) -> io::Result<()> {
    let gpu = profile.join("GPUCache");
    try_group(plan, &gpu, |plan| {
        if !plan.directory(&gpu)? { return Ok(vec![]); }
        let mut out = Vec::new();
        for p in entries(&gpu)? {
            let format = match p.file_name().and_then(|s| s.to_str()) {
                Some("index") => Format::GpuIndex,
                Some("data_0" | "data_1" | "data_2" | "data_3") => Format::GpuData,
                _ => return Err(windows::unsupported(format!("Unknown entry {}; move or back it up if you recognize it", p.display()))),
            };
            out.extend(classify(&p, format, deleting)?);
        }
        Ok(out)
    })?;
    let code = profile.join("Code Cache");
    try_group(plan, &code, |plan| {
        if !plan.directory(&code)? { return Ok(vec![]); }
        let mut out = Vec::new();
        for p in entries(&code)? {
            match p.file_name().and_then(|s| s.to_str()) {
                Some("js" | "wasm") if plan.directory(&p)? => (),
                _ => return Err(windows::unsupported(format!("Unknown cache entry {}; move or back it up if you recognize it", p.display()))),
            }
            for child in entries(&p)? {
                let name = child.file_name().and_then(|s| s.to_str()).unwrap_or_default();
                if name == "index-dir" && plan.directory(&child)? {
                    for index in entries(&child)? {
                        if index.file_name() != Some(std::ffi::OsStr::new("the-real-index")) {
                            return Err(windows::unsupported(format!("Unknown cache index entry {}", index.display())));
                        }
                        out.extend(classify(&index, Format::CodeIndex, deleting)?);
                    }
                } else if name == "index" || name.split_once('_').is_some_and(|(a,b)| a.len() == 16 && a.bytes().all(|x| x.is_ascii_hexdigit()) && b == "0") {
                    out.extend(classify(&child, Format::Code, deleting)?);
                } else {
                    return Err(windows::unsupported(format!("Unknown cache entry {}", child.display())));
                }
            }
        }
        Ok(out)
    })
}

fn inspect(roots: &Roots, deleting: bool) -> io::Result<Plan> {
    let mut plan = Plan::default();
    let config = roots.roaming.join("csv-folder.json");
    let mut skip_local = false;
    if plan.directory(&roots.roaming)? {
        match open_file(&config, deleting) {
            Ok(Some(target)) => {
                let path = content(&target.handle, 256 * 1024).ok()
                    .and_then(|s| serde_json::from_slice::<PathBuf>(&s).ok());
                let (inside_local, inside_roaming) = if let Some(path) = path.filter(|p| windows::normal_dos(p)) {
                    match windows::check_custom_path(&path) {
                        Ok(()) => (windows::within(&path, &roots.local), windows::within(&path, &roots.roaming)),
                        Err(_) => (true, true),
                    }
                } else { (true, true) };
                skip_local = inside_local;
                if inside_roaming || inside_local {
                    plan.report_skip(&config, "Custom export folder is inside app data, or the setting cannot be safely resolved. Move/back up your exports and choose an ordinary outside folder in Video Tagger first.");
                } else { plan.targets.push(target); }
            }
            Ok(None) => (),
            Err(e) if e.kind() == io::ErrorKind::Unsupported => {
                skip_local = true;
                plan.report_skip(&config, format!("Unsafe export setting; unable to rule out a custom export folder: {e}"));
            }
            Err(e) => return Err(e),
        }
    }
    if skip_local {
        plan.report_skip(&roots.local, "May contain the custom CSV destination; no local app-data changes made");
        return Ok(plan);
    }
    let profile = roots.local.join(r"EBWebView\Default");
    if !plan.directory(&profile)? {
        plan.notes.push(format!("No recognized WebView2 Default profile at {}", profile.display()));
        return Ok(plan);
    }
    // A pending SQLite WAL/SHM/journal might contain data. A rollback journal
    // in the verified legacy format can be removed only alongside matching History.
    let history = profile.join("History");
    try_group(&mut plan, &history, |_| {
        let mut selected = Vec::new();
        if exists_forbidden(&profile.join("History-wal"))? || exists_forbidden(&profile.join("History-shm"))? {
            return Err(windows::unsupported("History has a WAL/SHM sidecar; cleanup of this database was skipped"));
        }
        if let Some(target) = classify(&history, Format::History, deleting)? {
            let journal = profile.join("History-journal");
            if let Some(journal) = open_file(&journal, deleting)? {
                let bytes = content(&journal.handle, CONTENT_MAX)?;
                let expected = bytes.is_empty() || (bytes.len() >= 512 && (bytes.starts_with(&[0; 12])
                    || bytes.starts_with(&[0xd9,0xd5,0x05,0xf9,0x20,0xa1,0x63,0xd7]))
                    && matches!(u32::from_be_bytes(bytes[20..24].try_into().unwrap()), 512 | 1024 | 2048 | 4096));
                if !expected { return Err(windows::unsupported("Unrecognized History journal; both files retained")); }
                selected.push(journal);
            }
            selected.push(target);
        }
        Ok(selected)
    })?;
    for (name, format) in [("Preferences", Format::BrowserPrefs), ("Secure Preferences", Format::SecurePrefs)] {
        let p = profile.join(name);
        try_group(&mut plan, &p, |_| Ok(classify(&p, format, deleting)?.into_iter().collect()))?;
    }
    caches(&mut plan, &profile, deleting)?;
    plan.notes.push("Other directories and files are retained, including cookies, local/session storage (which can include the theme), other profile databases and all unrecognized caches.".into());
    Ok(plan)
}

fn interact(roots: &Roots, apply: bool, mut input: impl BufRead, mut output: impl Write, check: impl Fn() -> io::Result<()>) -> io::Result<()> {
    writeln!(output, "Video Tagger optional cleanup — runs as the current Windows user")?;
    writeln!(output, "Installed and portable Video Tagger currently SHARE this data.")?;
    writeln!(output, "Current-user roots (never deleted recursively):\n  {}\n  {}", roots.roaming.display(), roots.local.display())?;
    check()?;
    let preview = inspect(roots, false)?;
    for note in &preview.notes { writeln!(output, "  {note}")?; }
    if preview.targets.is_empty() {
        writeln!(output, "No positively identified files to remove. No changes made.")?;
        return Ok(());
    }
    writeln!(output, "Selected for removal ({} exact files):", preview.targets.len())?;
    for target in &preview.targets { writeln!(output, "  {} ({} bytes)", target.path.display(), target.id[2])?; }
    writeln!(output, "The CSV folder preference may reset to default; recognized browser preferences, history and caches may be recreated on next launch. User exports, media, runtime and program files are not targeted.")?;
    if !apply { writeln!(output, "Dry run: no changes made.")?; return Ok(()); }
    writeln!(output, "Close Video Tagger and leave it closed. Type DELETE, then Enter, to remove only the files above. Anything else cancels.")?;
    output.flush()?;
    let mut text = String::new();
    (&mut input).take(32).read_line(&mut text)?;
    if !matches!(text.as_str(), "DELETE\r\n" | "DELETE\n") {
        writeln!(output, "Canceled. No changes made.")?;
        return Ok(());
    }
    let before = preview.snapshot();
    drop(preview);
    check()?;
    let plan = inspect(roots, true)?;
    if before != plan.snapshot() { return Err(io::Error::other("The files or settings changed since preview. Nothing removed; start a new preview.")); }
    check()?;
    // Acquire all deletion handles first, denying write/delete sharing. Stage
    // the dispositions on those exact handles; on failure, cancel all marks
    // before allowing any handle to close. Windows cleanup is not transactional.
    for (i, target) in plan.targets.iter().enumerate() {
        if let Err(e) = windows::mark_delete(&target.handle, true) {
            let mut undo_failed = false;
            for t in &plan.targets[..i] { undo_failed |= windows::mark_delete(&t.handle, false).is_err(); }
            return Err(at(&target.path, io::Error::other(format!("Cleanup did not complete: {e}. {}", if undo_failed { "Some files may have been removed; review another dry run." } else { "Pending deletions were canceled." }))));
        }
    }
    let Plan { directories, targets, .. } = plan;
    let paths: Vec<_> = targets.iter().map(|target| target.path.clone()).collect();
    drop(targets);
    for path in &paths {
        if exists_forbidden(path)? {
            return Err(at(path, io::Error::other("Removal not verified. It may be locked or recreated; no success claimed.")));
        }
    }
    drop(directories);
    writeln!(output, "Verified removal of {} listed files only. Other files and all directories were retained.", paths.len())?;
    Ok(())
}

fn run() -> io::Result<()> {
    use std::io::IsTerminal;
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let stdin = io::stdin();
    let stdout = io::stdout();
    let visible = stdin.is_terminal() && stdout.is_terminal();
    if matches!(args.as_slice(), [arg] if arg == "--help") {
        println!("Video Tagger optional cleanup
Open with no arguments to preview and confirm, or run with --dry-run to preview only.
This tool accepts no folders or automatic deletion flags. It never removes the extracted program files.");
        return Ok(());
    }
    let apply = match args.as_slice() {
        [] => visible,
        [arg] if arg == "--dry-run" => false,
        _ => return Err(io::Error::other("Usage: video-tagger-cleanup.exe [--dry-run]. No path arguments are accepted.")),
    };
    let (roaming, local) = windows::known_roots()?;
    interact(&Roots { roaming, local }, apply, stdin.lock(), stdout.lock(), windows::not_running)
}

fn main() {
    use std::io::IsTerminal;
    let result = run();
    if let Err(e) = &result {
        eprintln!("Cleanup stopped: {e}\nCheck the preview before retrying. Do not manually wipe app-data folders containing saved work.");
    }
    if std::env::args_os().len() == 1 && io::stdin().is_terminal() && io::stdout().is_terminal() {
        println!("Press Enter to close.");
        let _ = io::stdin().read_line(&mut String::new());
    }
    if result.is_err() { std::process::exit(1); }
}

use std::{fs, io::{self, Write}, path::{Component, Path, PathBuf, Prefix}};

pub fn valid_folder(path: &Path) -> bool {
    path.is_absolute() && matches!(path.components().next(), Some(Component::Prefix(p))
        if matches!(p.kind(), Prefix::Disk(_) | Prefix::UNC(_, _) | Prefix::VerbatimDisk(_) | Prefix::VerbatimUNC(_, _)))
        && path.components().all(|c| match c {
            Component::ParentDir | Component::CurDir => false,
            Component::Normal(s) => !s.to_string_lossy().contains([':', '\0']),
            _ => true,
        })
}

fn safe_stem(input: &str) -> String {
    let mut stem = String::new();
    let mut units = 0;
    for ch in input.chars() {
        units += ch.len_utf16();
        if units > 120 { break; }
        stem.push(if ch.is_control() || "<>:\"/\\|?*".contains(ch) { '_' } else { ch });
    }
    let stem = stem.trim_matches([' ', '.']);
    if stem.is_empty() { return "tags".into(); }
    let first = stem.split('.').next().unwrap_or_default().trim_end().to_ascii_uppercase();
    let device = matches!(first.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$")
        || ["COM", "LPT"].iter().any(|p| first.strip_prefix(p).is_some_and(|n| matches!(n, "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³")));
    if device { format!("_{stem}") } else { stem.to_owned() }
}

#[derive(Debug)]
pub enum WriteError {
    DestinationUnavailable,
    Unconfirmed(io::Error),
}

pub fn write_csv(folder: &Path, is_default: bool, stem: &str, text: &str) -> Result<PathBuf, WriteError> {
    write_spreadsheet(folder, is_default, stem, "csv", text.as_bytes())
}

pub fn write_xlsx(folder: &Path, is_default: bool, stem: &str, bytes: &[u8]) -> Result<PathBuf, WriteError> {
    write_spreadsheet(folder, is_default, stem, "xlsx", bytes)
}

// This helper is private: the two format-specific callers own their extensions.
fn write_spreadsheet(folder: &Path, is_default: bool, stem: &str, extension: &str, bytes: &[u8]) -> Result<PathBuf, WriteError> {
    // Until publication, only a temporary file can exist. It is safe to offer a retry.
    let unavailable = |_| WriteError::DestinationUnavailable;
    if is_default { fs::create_dir_all(folder).map_err(unavailable)?; }
    let stem = safe_stem(stem);
    let mut temp = tempfile::Builder::new().prefix(".video-tagger-").suffix(".tmp")
        .tempfile_in(folder).map_err(unavailable)?;
    temp.write_all(bytes).map_err(unavailable)?;
    temp.as_file().sync_all().map_err(unavailable)?;
    for n in 1..=1000 {
        let name = if n == 1 { format!("{stem}.{extension}") } else { format!("{stem} ({n}).{extension}") };
        let destination = folder.join(name);
        // On Windows tempfile uses MoveFileExW with replacement and cross-volume copy disabled.
        match temp.persist_noclobber(&destination) {
            Ok(_) => return Ok(destination),
            Err(e) if e.error.kind() == io::ErrorKind::AlreadyExists => temp = e.file,
            Err(e) => return Err(WriteError::Unconfirmed(e.error)),
        }
    }
    Err(WriteError::Unconfirmed(io::Error::new(io::ErrorKind::AlreadyExists, "All 1000 filenames are taken; use a different VID.")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_is_lazy_and_preserves_utf8_bytes_without_replacing_a_case_collision() {
        let root = tempfile::tempdir().unwrap();
        let folder = root.path().join("Video Tagger").join("Exports");
        assert!(!folder.exists());
        let bytes = "\u{feff}VID,Remarks\n123,測試\n";
        let first = write_csv(&folder, true, "Report", bytes).unwrap();
        let second = write_csv(&folder, false, "report", "another").unwrap();
        assert_eq!(first.file_name().unwrap(), "Report.csv");
        assert_eq!(second.file_name().unwrap(), "report (2).csv");
        assert_eq!(fs::read(first).unwrap(), bytes.as_bytes());
        assert_eq!(fs::read(second).unwrap(), b"another");
        assert_eq!(fs::read_dir(folder).unwrap().count(), 2);
    }

    #[test]
    fn xlsx_preserves_binary_bytes_and_collides_only_with_the_same_format() {
        let root = tempfile::tempdir().unwrap();
        let folder = root.path();
        let bytes = b"PK\x03\x04\0\xff";
        let csv = write_csv(folder, false, "Report", "csv").unwrap();
        let first = write_xlsx(folder, false, "Report", bytes).unwrap();
        let next = write_xlsx(folder, false, "Report", bytes).unwrap();
        assert_eq!(first.file_name().unwrap(), "Report.xlsx");
        assert_eq!(next.file_name().unwrap(), "Report (2).xlsx");
        assert_eq!(fs::read(csv).unwrap(), b"csv");
        assert_eq!(fs::read(first).unwrap(), bytes);
        assert_eq!(fs::read(next).unwrap(), bytes);
    }

    #[test]
    fn missing_custom_folder_is_never_created() {
        let root = tempfile::tempdir().unwrap();
        let missing = root.path().join("missing");
        let workbook = b"PK\x03\x04example workbook bytes";
        assert!(matches!(
            write_xlsx(&missing, false, "Report", workbook),
            Err(WriteError::DestinationUnavailable)
        ));
        assert!(matches!(
            write_csv(&missing, false, "Report", "test"),
            Err(WriteError::DestinationUnavailable)
        ));
        assert!(!missing.exists());

        let default = root.path().join("Exports");
        let written = write_xlsx(&default, true, "Report", workbook).unwrap();
        assert_eq!(written, default.join("Report.xlsx"));
        assert_eq!(fs::read(written).unwrap(), workbook);
        assert_eq!(fs::read_dir(default).unwrap().count(), 1);
    }

    #[test]
    fn filename_cannot_escape_or_target_a_device() {
        assert_eq!(safe_stem("../a:b\\c?"), "_a_b_c_");
        assert_eq!(safe_stem("COM¹ .txt"), "_COM¹ .txt");
        assert_eq!(safe_stem("..."), "tags");
        assert!(safe_stem(&"🧪".repeat(200)).encode_utf16().count() <= 121);
        assert!(!valid_folder(Path::new(r"\\.\PhysicalDrive0")));
        assert!(!valid_folder(Path::new(r"C:\a\..\b")));
        assert!(valid_folder(Path::new(r"\\server\share\資料")));
    }

    #[test]
    fn concurrent_publish_does_not_overwrite() {
        let root = tempfile::tempdir().unwrap();
        std::thread::scope(|threads| {
            let workers: Vec<_> = (0..8).map(|n| {
                let folder = root.path();
                threads.spawn(move || {
                    let text = format!("row {n}");
                    (write_csv(folder, false, "same", &text).unwrap(), text)
                })
            }).collect();
            for worker in workers {
                let (path, text) = worker.join().unwrap();
                assert_eq!(fs::read_to_string(path).unwrap(), text);
            }
        });
        assert_eq!(fs::read_dir(root.path()).unwrap().count(), 8);
    }
}

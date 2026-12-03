use std::{
    ffi::{OsStr, OsString, c_void},
    fs::{File, OpenOptions},
    io,
    mem::size_of,
    os::windows::{ffi::{OsStrExt, OsStringExt}, fs::OpenOptionsExt, io::{AsRawHandle, FromRawHandle}},
    path::{Component, Path, PathBuf, Prefix},
    ptr::null_mut,
};
use windows_sys::{core::GUID, Win32::{
    Foundation::{ERROR_NO_MORE_FILES, GENERIC_READ, INVALID_HANDLE_VALUE},
    Globalization::{CSTR_EQUAL, CompareStringOrdinal},
    Storage::FileSystem::*,
    System::{Com::CoTaskMemFree, Diagnostics::ToolHelp::*},
    UI::Shell::{FOLDERID_LocalAppData, FOLDERID_Profile, FOLDERID_RoamingAppData, SHGetKnownFolderPath},
}};

pub fn unsupported(message: impl Into<String>) -> io::Error {
    io::Error::new(io::ErrorKind::Unsupported, message.into())
}

fn wide(text: &OsStr) -> Vec<u16> { text.encode_wide().collect() }
fn equal(a: &OsStr, b: &OsStr) -> bool {
    let (a, b) = (wide(a), wide(b));
    // Windows ordinal case folding also covers non-ASCII names in profile paths.
    unsafe { CompareStringOrdinal(a.as_ptr(), a.len() as i32, b.as_ptr(), b.len() as i32, 1) == CSTR_EQUAL }
}

pub fn within(path: &Path, root: &Path) -> bool {
    let mut parts = path.components();
    root.components().all(|r| parts.next().is_some_and(|p| equal(p.as_os_str(), r.as_os_str())))
}

pub fn normal_dos(path: &Path) -> bool {
    let mut parts = path.components();
    matches!(parts.next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_)))
        && parts.next() == Some(Component::RootDir)
        && parts.all(|p| match p {
            Component::Normal(s) => s.to_str().is_some_and(|s| !s.ends_with([' ', '.']) && !s.contains([':', '\0'])),
            _ => false,
        })
}

fn known_folder(id: &GUID) -> io::Result<PathBuf> {
    // DONT_VERIFY: resolve the configured path without creating it or forcing access.
    let mut value = null_mut();
    let result = unsafe { SHGetKnownFolderPath(id, 0x4000, null_mut(), &mut value) };
    if result < 0 || value.is_null() {
        return Err(io::Error::other(format!("Windows known folder unavailable (0x{result:08x})")));
    }
    let len = (0..).find(|n| unsafe { *value.add(*n) } == 0).unwrap();
    let path = PathBuf::from(OsString::from_wide(unsafe { std::slice::from_raw_parts(value, len) }));
    unsafe { CoTaskMemFree(value.cast()) };
    Ok(path)
}

pub fn known_roots() -> io::Result<(PathBuf, PathBuf)> {
    let profile = known_folder(&FOLDERID_Profile)?;
    let roaming = known_folder(&FOLDERID_RoamingAppData)?;
    let local = known_folder(&FOLDERID_LocalAppData)?;
    validate_roots(&profile, &roaming, &local)?;
    let volume = wide(profile.components().next().unwrap().as_os_str());
    let volume = [volume.as_slice(), &[b'\\' as u16, 0]].concat();
    if unsafe { GetDriveTypeW(volume.as_ptr()) } != 3 { // DRIVE_FIXED
        return Err(unsupported("The current Windows profile is not on a fixed local drive."));
    }
    Ok((roaming.join(super::BUNDLE_ID), local.join(super::BUNDLE_ID)))
}

pub fn validate_roots(profile: &Path, roaming: &Path, local: &Path) -> io::Result<()> {
    if !normal_dos(profile) || profile.components().count() < 3
        || !normal_dos(roaming) || !normal_dos(local)
        || !equal(roaming.as_os_str(), profile.join(r"AppData\Roaming").as_os_str())
        || !equal(local.as_os_str(), profile.join(r"AppData\Local").as_os_str())
    {
        return Err(unsupported(format!("Unexpected or redirected Windows app-data paths; nothing removed. Roaming: {}. Local: {}.", roaming.display(), local.display())));
    }
    Ok(())
}

pub fn info(file: &File) -> io::Result<BY_HANDLE_FILE_INFORMATION> {
    let mut data = BY_HANDLE_FILE_INFORMATION::default();
    if unsafe { GetFileInformationByHandle(file.as_raw_handle(), &mut data) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(data)
}

fn actual_dos(file: &File) -> io::Result<PathBuf> {
    let mut buf = vec![0u16; 32768];
    let n = unsafe { GetFinalPathNameByHandleW(file.as_raw_handle(), buf.as_mut_ptr(), buf.len() as u32, 0) } as usize;
    if n == 0 { return Err(io::Error::last_os_error()); }
    if n >= buf.len() || !buf[..n].starts_with(&[92, 92, 63, 92]) {
        return Err(unsupported("Could not prove the resolved Windows path."));
    }
    Ok(PathBuf::from(OsString::from_wide(&buf[4..n])))
}

pub fn open_checked(path: &Path, dir: bool, deleting: bool) -> io::Result<Option<File>> {
    let file = match OpenOptions::new()
        .access_mode(if dir { FILE_LIST_DIRECTORY | FILE_READ_ATTRIBUTES } else { GENERIC_READ | if deleting { DELETE } else { 0 } })
        .share_mode(if deleting { 0 } else { FILE_SHARE_READ })
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT | FILE_FLAG_BACKUP_SEMANTICS)
        .open(path)
    {
        Ok(file) => file,
        Err(e) if matches!(e.raw_os_error(), Some(2 | 3)) => return Ok(None),
        Err(e) => return Err(e),
    };
    let data = info(&file)?;
    let forbidden = FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_OFFLINE | FILE_ATTRIBUTE_ENCRYPTED;
    if data.dwFileAttributes & forbidden != 0
        || (data.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY != 0) != dir
        || !equal(actual_dos(&file)?.as_os_str(), path.as_os_str())
        || (!dir && (data.nNumberOfLinks != 1 || data.dwFileAttributes & (FILE_ATTRIBUTE_READONLY | FILE_ATTRIBUTE_SYSTEM) != 0))
    {
        return Err(unsupported("Reparse point, redirected path, wrong type, hard link or protected file"));
    }
    if !dir { plain_stream(&file)?; }
    Ok(Some(file))
}

fn plain_stream(file: &File) -> io::Result<()> {
    // One FILE_STREAM_INFO record for the default ::$DATA stream, and no other streams.
    let mut data = [0u64; 512];
    if unsafe { GetFileInformationByHandleEx(file.as_raw_handle(), FileStreamInfo, data.as_mut_ptr().cast(), size_of::<[u64; 512]>() as u32) } == 0 {
        return Err(unsupported(format!("Cannot prove the file has no extra data streams: {}", io::Error::last_os_error())));
    }
    let stream = unsafe { &*data.as_ptr().cast::<FILE_STREAM_INFO>() };
    let offset = std::mem::offset_of!(FILE_STREAM_INFO, StreamName);
    let name = unsafe { std::slice::from_raw_parts(data.as_ptr().cast::<u8>().add(offset).cast::<u16>(), 7) };
    if stream.NextEntryOffset != 0 || stream.StreamNameLength != 14 || name != [58,58,36,68,65,84,65] {
        return Err(unsupported("Unexpected or extra NTFS data streams"));
    }
    Ok(())
}

pub fn mark_delete(file: &File, enabled: bool) -> io::Result<()> {
    let info = FILE_DISPOSITION_INFO { DeleteFile: enabled };
    if unsafe { SetFileInformationByHandle(file.as_raw_handle(), FileDispositionInfo, (&info as *const FILE_DISPOSITION_INFO).cast::<c_void>(), size_of::<FILE_DISPOSITION_INFO>() as u32) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

pub fn not_running() -> io::Result<()> {
    let handle = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
    if handle == INVALID_HANDLE_VALUE { return Err(io::Error::last_os_error()); }
    let _snapshot = unsafe { File::from_raw_handle(handle) };
    let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
    if unsafe { Process32FirstW(handle, &mut entry) } == 0 { return Err(io::Error::last_os_error()); }
    loop {
        let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
        let name = OsString::from_wide(&entry.szExeFile[..len]);
        if equal(&name, OsStr::new("video-tagger.exe")) {
            return Err(io::Error::other("Video Tagger is still open. Close both the installed and portable copies and retry."));
        }
        if unsafe { Process32NextW(handle, &mut entry) } == 0 {
            let error = io::Error::last_os_error();
            if error.raw_os_error() == Some(ERROR_NO_MORE_FILES as i32) { return Ok(()); }
            return Err(error);
        }
    }
}

// Reject an ambiguous destination instead of querying through an alias, network
// drive or junction. Hold each existing ancestor until this check is complete.
pub fn check_custom_path(path: &Path) -> io::Result<()> {
    let mut walked = PathBuf::new();
    let mut guards = Vec::new();
    for component in path.components() {
        walked.push(component.as_os_str());
        if matches!(component, Component::Prefix(_)) { continue; }
        if matches!(component, Component::RootDir) {
            let root = [wide(walked.as_os_str()).as_slice(), &[0]].concat();
            if unsafe { GetDriveTypeW(root.as_ptr()) } != 3 {
                return Err(unsupported("The custom destination is not on a fixed local drive"));
            }
        }
        match open_checked(&walked, true, false)? {
            Some(handle) => guards.push(handle),
            None => break,
        }
    }
    Ok(())
}

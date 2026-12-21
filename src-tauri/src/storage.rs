use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Deserialize;
use serde_json::Value;
use std::{
    fs,
    io::{self, ErrorKind, Write},
    path::{Path, PathBuf},
};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::DialogExt;
use tempfile::NamedTempFile;

#[derive(Deserialize)]
pub(crate) struct BundleFile {
    relative_path: String,
    content: String,
    is_base64: bool,
}

fn workspace_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|directory| directory.join("workspace.json"))
        .map_err(|err| format!("Could not resolve the app data directory: {err}"))
}

pub(crate) fn write_atomically(path: &Path, content: &[u8]) -> io::Result<()> {
    let directory = path
        .parent()
        .ok_or_else(|| io::Error::new(ErrorKind::InvalidInput, "missing parent directory"))?;
    let mut temporary = NamedTempFile::new_in(directory)?;
    temporary.write_all(content)?;
    temporary.as_file().sync_all()?;
    temporary.persist(path)?;
    Ok(())
}

const VERSION: u64 = 2;
const BACKUP_COUNT: usize = 5;
const PNG_PREFIX: &str = "data:image/png;base64,";

#[derive(serde::Serialize)]
pub(crate) struct WorkspaceLoad {
    data: Option<Value>,
    warning: Option<String>,
}

fn invalid(message: impl Into<String>) -> io::Error {
    io::Error::new(ErrorKind::InvalidData, message.into())
}

fn decode_png(encoded: &str) -> io::Result<Vec<u8>> {
    let bytes = STANDARD
        .decode(encoded)
        .map_err(|_| invalid("Invalid PNG base64"))?;
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err(invalid("PNG データが無効です"));
    }
    Ok(bytes)
}

fn validate(data: &Value) -> io::Result<()> {
    let fields = data
        .as_object()
        .ok_or_else(|| invalid("Expected workspace object"))?;
    for (key, value) in fields {
        let valid = match key.as_str() {
            "schemaVersion" => match value.as_u64() {
                Some(1 | VERSION) => true,
                Some(v) if v > VERSION => {
                    return Err(io::Error::new(
                        ErrorKind::Unsupported,
                        format!("Unsupported workspace version {v}"),
                    ))
                }
                _ => false,
            },
            "completedLessonIds" | "completedProjectIds" => value
                .as_array()
                .is_some_and(|items| items.iter().all(Value::is_string)),
            "artifacts" | "snapshots" | "benchmarks" => value
                .as_array()
                .is_some_and(|items| items.iter().all(Value::is_object)),
            "profile" | "aiConfig" | "quizAnswers" | "drillAnswers" | "drillUserNotes" => {
                value.is_object()
            }
            "customHeadset" => value.is_null() || value.is_object(),
            "selectedHeadsetId" => value.is_string(),
            _ => true,
        };
        if !valid {
            return Err(invalid(format!("Invalid workspace field {key}")));
        }
    }
    Ok(())
}

// Inspect each component before descending, including dangling links.
fn directory(path: &Path, create: bool) -> io::Result<()> {
    if create {
        match fs::create_dir(path) {
            Err(e) if e.kind() == ErrorKind::AlreadyExists => (),
            result => result?,
        }
    }
    let meta = fs::symlink_metadata(path)?;
    if !meta.is_dir() || is_link(&meta) {
        return Err(invalid(format!("Unsafe directory {}", path.display())));
    }
    Ok(())
}

pub(crate) fn is_link(meta: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        return meta.file_attributes() & 0x400 != 0; // FILE_ATTRIBUTE_REPARSE_POINT
    }
    #[cfg(not(windows))]
    meta.is_symlink()
}

fn read_file(path: &Path) -> io::Result<Option<Vec<u8>>> {
    match fs::symlink_metadata(path) {
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
        Ok(meta) if meta.is_file() && !is_link(&meta) => fs::read(path).map(Some),
        _ => Err(invalid(format!("Unsafe file {}", path.display()))),
    }
}

fn png_id(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn asset_path(root: &Path, id: &str, create: bool) -> io::Result<PathBuf> {
    if id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(invalid("Invalid snapshot asset ID"));
    }
    let assets = root.join("assets");
    directory(&assets, create)?;
    let snapshots = assets.join("snapshots");
    directory(&snapshots, create)?;
    Ok(snapshots.join(format!("{id}.png")))
}

fn read_asset(root: &Path, reference: &str) -> io::Result<Vec<u8>> {
    let id = reference
        .strip_prefix("asset:snapshots/")
        .and_then(|s| s.strip_suffix(".png"))
        .ok_or_else(|| invalid("Invalid snapshot reference"))?;
    let path = asset_path(root, id, false).map_err(|e| match e.kind() {
        ErrorKind::NotFound => invalid("Missing snapshot directory"),
        _ => e,
    })?;
    let bytes = read_file(&path)?.ok_or_else(|| invalid("Missing snapshot"))?;
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") || png_id(&bytes) != id {
        return Err(invalid("Damaged snapshot"));
    }
    Ok(bytes)
}

#[derive(Clone, Copy)]
enum Images {
    Validate,
    Embed,
    Extract,
}

fn images(root: &Path, value: &mut Value, field: &str, mode: Images) -> io::Result<()> {
    if field == "pngBase64" && !value.is_string() {
        return Err(invalid("Invalid PNG field"));
    }
    match value {
        Value::Object(fields) => {
            for (key, item) in fields {
                images(root, item, key, mode)?;
            }
        }
        Value::Array(items) => {
            for item in items {
                images(root, item, "", mode)?;
            }
        }
        Value::String(s)
            if s.starts_with("asset:snapshots/")
                || (field == "pngBase64" && s.starts_with("asset:")) =>
        {
            let bytes = read_asset(root, s)?;
            if matches!(mode, Images::Embed) {
                *s = format!("{PNG_PREFIX}{}", STANDARD.encode(bytes));
            }
        }
        Value::String(s)
            if s.starts_with(PNG_PREFIX) || (field == "pngBase64" && !s.is_empty()) =>
        {
            let bytes = decode_png(s.strip_prefix(PNG_PREFIX).unwrap_or(s))?;
            if matches!(mode, Images::Extract) {
                let id = png_id(&bytes);
                let path = asset_path(root, &id, true)?;
                if read_file(&path)?.as_deref() != Some(&bytes) {
                    write_atomically(&path, &bytes)?;
                }
                *s = format!("asset:snapshots/{id}.png");
            }
        }
        _ => (),
    }
    Ok(())
}

fn parse(root: &Path, bytes: &[u8], mode: Images) -> io::Result<Value> {
    let mut data: Value = serde_json::from_slice(bytes).map_err(|e| invalid(e.to_string()))?;
    validate(&data)?;
    images(root, &mut data, "", mode)?;
    Ok(data)
}

fn encode(root: &Path, mut data: Value) -> io::Result<Vec<u8>> {
    validate(&data)?;
    data["schemaVersion"] = VERSION.into();
    images(root, &mut data, "", Images::Extract)?;
    Ok(serde_json::to_vec_pretty(&data)?)
}

fn timestamp() -> u128 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos()
}

fn generation(path: &Path) -> Option<u128> {
    path.file_name()?
        .to_str()?
        .strip_prefix("workspace-")?
        .strip_suffix(".json")?
        .parse()
        .ok()
}

fn backups(root: &Path) -> io::Result<Vec<PathBuf>> {
    let dir = root.join("backups");
    directory(&dir, true)?;
    let mut files = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        if generation(&entry.path()).is_some() && entry.file_type()?.is_file() {
            files.push(entry.path());
        }
    }
    files.sort_by_cached_key(|p| std::cmp::Reverse(generation(p)));
    Ok(files)
}

fn replace(
    path: &Path,
    original: &[u8],
    keep: usize,
    content: impl FnOnce() -> io::Result<Vec<u8>>,
) -> io::Result<()> {
    let root = path.parent().unwrap();
    let copies = backups(root)?;
    let next = copies
        .first()
        .and_then(|p| generation(p))
        .unwrap_or(0)
        .checked_add(1)
        .ok_or_else(|| invalid("Backup generation overflow"))?
        .max(timestamp());
    let backup = root.join("backups").join(format!("workspace-{next}.json"));
    write_atomically(&backup, original)?;
    write_atomically(path, &content()?)?;
    for old in copies.iter().skip(keep.saturating_sub(1)) {
        fs::remove_file(old)?;
    }
    Ok(())
}

fn save_workspace(path: &Path, data: Value, keep: usize) -> io::Result<()> {
    let root = path.parent().unwrap();
    let content = encode(root, data)?;
    if let Some(original) = read_file(path)? {
        // A concurrent edit may have damaged or upgraded the file since hydration.
        parse(root, &original, Images::Validate)?;
        replace(path, &original, keep, || Ok(content))
    } else {
        write_atomically(path, &content)
    }
}

fn restore_latest_valid_backup(path: &Path) -> io::Result<Option<Value>> {
    let root = path.parent().unwrap();
    for backup in backups(root)? {
        let Some(bytes) = read_file(&backup)? else {
            continue;
        };
        match parse(root, &bytes, Images::Embed) {
            Ok(mut data) => {
                data["schemaVersion"] = VERSION.into();
                write_atomically(path, &encode(root, data.clone())?)?;
                return Ok(Some(data));
            }
            Err(e) if matches!(e.kind(), ErrorKind::InvalidData | ErrorKind::Unsupported) => {
                continue
            }
            Err(e) => return Err(e),
        }
    }
    Ok(None)
}

fn load_workspace(path: &Path) -> io::Result<WorkspaceLoad> {
    let root = path.parent().unwrap();
    let Some(original) = read_file(path)? else {
        return Ok(WorkspaceLoad {
            data: None,
            warning: None,
        });
    };
    match parse(root, &original, Images::Embed) {
        Ok(mut data) => {
            if data.get("schemaVersion").and_then(Value::as_u64) != Some(VERSION) {
                data["schemaVersion"] = VERSION.into();
                replace(path, &original, BACKUP_COUNT, || encode(root, data.clone()))?;
            }
            Ok(WorkspaceLoad {
                data: Some(data),
                warning: None,
            })
        }
        Err(e) if e.kind() == ErrorKind::InvalidData => {
            let dir = root.join("quarantine");
            directory(&dir, true)?;
            let mut stamp = timestamp();
            while dir
                .join(format!("workspace-{stamp}.corrupt.json"))
                .try_exists()?
            {
                stamp += 1;
            }
            // Keep the original in place until recovery succeeds, even on I/O errors.
            write_atomically(
                &dir.join(format!("workspace-{stamp}.corrupt.json")),
                &original,
            )?;
            let data = restore_latest_valid_backup(path)?;
            let message = if data.is_some() {
                "破損したワークスペースを隔離し、バックアップから復元しました。"
            } else {
                fs::remove_file(path)?;
                "破損したワークスペースを隔離しました。有効なバックアップがないため初期状態で開きます。"
            };
            Ok(WorkspaceLoad {
                data,
                warning: Some(message.into()),
            })
        }
        Err(e) => Err(e),
    }
}

fn with_workspace<T>(
    app: &AppHandle,
    action: impl FnOnce(&Path) -> io::Result<T>,
) -> Result<T, String> {
    let path = workspace_path(app)?;
    let root = path.parent().ok_or("Missing workspace data directory")?;
    let run = || {
        fs::create_dir_all(root)?;
        directory(root, false)?;
        let lock = fs::File::options()
            .create(true)
            .write(true)
            .truncate(false)
            .read(true)
            .open(root.join("workspace.lock"))?;
        lock.lock()?;
        action(&path)
    };
    run().map_err(|e| format!("{}: {e}", path.display()))
}

#[tauri::command]
pub(crate) async fn load_workspace_data(app: AppHandle) -> Result<WorkspaceLoad, String> {
    tauri::async_runtime::spawn_blocking(move || with_workspace(&app, load_workspace))
        .await
        .map_err(|err| err.to_string())?
}

#[tauri::command]
pub(crate) async fn save_workspace_data(app: AppHandle, data: Value) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        with_workspace(&app, |path| save_workspace(path, data, BACKUP_COUNT))
    })
    .await
    .map_err(|err| err.to_string())?
}

async fn export_file(
    app: AppHandle,
    default_name: String,
    content: Vec<u8>,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(file) = app
            .dialog()
            .file()
            .set_file_name(default_name)
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let path = file.into_path().map_err(|err| err.to_string())?;
        fs::write(&path, content)
            .map_err(|err| format!("Could not write {}: {err}", path.display()))?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub(crate) async fn export_text_file(
    app: AppHandle,
    default_name: String,
    content: String,
) -> Result<Option<String>, String> {
    export_file(app, default_name, content.into_bytes()).await
}

#[tauri::command]
pub(crate) async fn export_png_file(
    app: AppHandle,
    default_name: String,
    png_base64: String,
) -> Result<Option<String>, String> {
    let content = decode_png(&png_base64).map_err(|err| err.to_string())?;
    export_file(app, default_name, content).await
}

const MAX_WEBM_BYTES: usize = 64 * 1024 * 1024;

fn decode_webm(encoded: &str) -> io::Result<Vec<u8>> {
    if encoded.len() > MAX_WEBM_BYTES.div_ceil(3) * 4 {
        return Err(invalid("WebM 動画は 64 MiB 以下にしてください。"));
    }
    let bytes = STANDARD
        .decode(encoded)
        .map_err(|_| invalid("WebM の Base64 データが無効です。"))?;
    if bytes.len() > MAX_WEBM_BYTES {
        return Err(invalid("WebM 動画は 64 MiB 以下にしてください。"));
    }
    let Some(header) = bytes.strip_prefix(b"\x1A\x45\xDF\xA3") else {
        return Err(invalid("WebM データが無効です。"));
    };
    let (mut fields, mut rest) =
        ebml_payload(header).ok_or_else(|| invalid("WebM ヘッダーが無効です。"))?;
    let mut is_webm = false;
    while let Some(&id) = fields.first() {
        let id_width = id.leading_zeros() as usize + 1;
        let Some((value, next)) = fields.get(id_width..).and_then(ebml_payload) else {
            return Err(invalid("WebM ヘッダーが無効です。"));
        };
        if &fields[..id_width] == b"\x42\x82" {
            is_webm = value == b"webm";
        }
        fields = next;
    }
    if !is_webm {
        return Err(invalid("WebM の DocType が無効です。"));
    }
    while let [0xEC | 0xBF, size_and_payload @ ..] = rest {
        let (_, next) = ebml_payload(size_and_payload)
            .ok_or_else(|| invalid("WebM セグメント前の Void または CRC-32 が無効です。"))?;
        rest = next;
    }
    let segment_size = rest.strip_prefix(b"\x18\x53\x80\x67").and_then(ebml_size);
    if segment_size.is_none() {
        return Err(invalid("WebM セグメントが無効です。"));
    }
    Ok(bytes)
}

fn ebml_payload(bytes: &[u8]) -> Option<(&[u8], &[u8])> {
    let (size, width) = ebml_size(bytes)?;
    let size = usize::try_from(size?).ok()?;
    bytes[width..].split_at_checked(size)
}

fn ebml_size(bytes: &[u8]) -> Option<(Option<u64>, usize)> {
    let first = *bytes.first()?;
    let width = first.leading_zeros() as usize + 1;
    if width > 8 {
        return None;
    }
    let marker = 0x80 >> (width - 1);
    let value = bytes
        .get(1..width)?
        .iter()
        .fold(u64::from(first ^ marker), |size, &byte| {
            (size << 8) | u64::from(byte)
        });
    // All value bits set denotes an unknown size.
    Some(((value != (1u64 << (width * 7)) - 1).then_some(value), width))
}

fn webm_extension(path: &Path) -> bool {
    path.extension()
        .and_then(|part| part.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("webm"))
}

fn write_video(path: &Path, content: &[u8]) -> io::Result<()> {
    if !webm_extension(path) {
        return Err(invalid("保存先に .webm ファイルを指定してください。"));
    }
    validate_video_destination(path)?;
    write_atomically(path, content)
}

pub(crate) fn validate_video_destination(path: &Path) -> io::Result<()> {
    use std::path::Component;
    if !path.is_absolute()
        || path
            .components()
            .any(|part| matches!(part, Component::ParentDir | Component::CurDir))
    {
        return Err(invalid("保存先が無効です。"));
    }
    let mut destination = PathBuf::new();
    for part in path
        .parent()
        .ok_or_else(|| invalid("保存先が無効です。"))?
        .components()
    {
        destination.push(part);
        if matches!(part, Component::Normal(_)) {
            directory(&destination, false)?;
        }
    }
    match fs::symlink_metadata(path) {
        Ok(meta) if !meta.is_file() || is_link(&meta) => return Err(invalid("保存先が無効です。")),
        Ok(_) => (),
        Err(err) if err.kind() == ErrorKind::NotFound => (),
        Err(err) => return Err(err),
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn save_video_file(
    app: AppHandle,
    default_name: String,
    video_base64: String,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let suggested = Path::new(&default_name);
        if default_name.contains(['/', '\\', ':', '\0']) || !webm_extension(suggested) {
            return Err("保存ファイル名に .webm を指定してください。".into());
        }
        let content = decode_webm(&video_base64).map_err(|err| err.to_string())?;
        let Some(file) = app
            .dialog()
            .file()
            .set_file_name(default_name)
            .add_filter("WebM", &["webm"])
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let path = file.into_path().map_err(|err| err.to_string())?;
        let path = if path.extension().is_none() {
            path.with_extension("webm")
        } else {
            path
        };
        write_video(&path, &content).map_err(|err| err.to_string())?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|err| err.to_string())?
}

pub(crate) fn sanitize_relative_path(path: &str) -> Result<PathBuf, String> {
    let invalid = || format!("Invalid relative bundle path: {path:?}");
    // Interpret Windows and Unix separators consistently on every host.
    if path.starts_with(['/', '\\']) || path.contains([':', '\0']) {
        return Err(invalid());
    }

    let mut clean = PathBuf::new();
    for component in path.split(['/', '\\']) {
        match component {
            "" | "." => {}
            ".." => return Err(invalid()),
            name if name.ends_with(['.', ' ']) => return Err(invalid()),
            name => clean.push(name),
        }
    }
    if clean.as_os_str().is_empty() {
        return Err(invalid());
    }
    Ok(clean)
}

fn prepare_bundle(files: Vec<BundleFile>) -> Result<Vec<(PathBuf, Vec<u8>)>, String> {
    files
        .into_iter()
        .map(|file| {
            let relative_path = sanitize_relative_path(&file.relative_path)?;
            let content = if file.is_base64 {
                STANDARD.decode(file.content).map_err(|err| {
                    format!("Invalid base64 in {}: {err}", relative_path.display())
                })?
            } else {
                file.content.into_bytes()
            };
            Ok((relative_path, content))
        })
        .collect()
}

fn write_bundle(directory: &Path, files: &[(PathBuf, Vec<u8>)]) -> Result<(), String> {
    let root = directory.canonicalize().map_err(|err| {
        format!(
            "Could not resolve export folder {}: {err}",
            directory.display()
        )
    })?;

    for (relative_path, content) in files {
        let mut parent = root.clone();
        let mut components = relative_path.iter();
        let filename = components.next_back().ok_or("Missing bundle filename")?;
        for component in components {
            parent.push(component);
            match fs::create_dir(&parent) {
                Ok(()) => {}
                Err(err) if err.kind() == ErrorKind::AlreadyExists => {}
                Err(err) => return Err(format!("Could not create {}: {err}", parent.display())),
            }
            let metadata = fs::symlink_metadata(&parent)
                .map_err(|err| format!("Could not inspect {}: {err}", parent.display()))?;
            if !metadata.is_dir()
                || !parent
                    .canonicalize()
                    .is_ok_and(|path| path.starts_with(&root))
            {
                return Err(format!("Invalid bundle directory: {}", parent.display()));
            }
        }
        let target = parent.join(filename);
        write_atomically(&target, content)
            .map_err(|err| format!("Could not write {}: {err}", target.display()))?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn export_portfolio_bundle(
    app: AppHandle,
    files: Vec<BundleFile>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let files = prepare_bundle(files)?;
        let folder = app
            .dialog()
            .file()
            .blocking_pick_folder()
            .ok_or("Portfolio bundle export canceled")?;
        let directory = folder.into_path().map_err(|err| err.to_string())?;
        write_bundle(&directory, &files)?;
        Ok(directory.to_string_lossy().into_owned())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tempfile::tempdir;

    const TEST_WEBM: &[u8] = b"\x1A\x45\xDF\xA3\x87\x42\x82\x84webm\x18\x53\x80\x67\xff";

    #[test]
    fn decodes_ebml_sizes_of_all_widths_and_distinguishes_unknown_sizes() {
        for width in 1..=8 {
            let marker = 0x80 >> (width - 1);
            let mut vint = vec![0xff; width];
            vint[0] = marker | (marker - 1);
            assert_eq!(ebml_size(&vint), Some((None, width)));
            vint[width - 1] -= 1;
            assert_eq!(
                ebml_size(&vint),
                Some((Some((1u64 << (width * 7)) - 2), width))
            );
            assert_eq!(ebml_size(&vint[..width - 1]), None);
        }
        assert_eq!(ebml_size(&[0; 9]), None);
        assert_eq!(
            ebml_size(&[0x01, 0, 0, 0, 0, 0, 0, 0x07]),
            Some((Some(7), 8))
        );
    }

    #[test]
    fn accepts_eight_byte_webm_sizes() {
        let webm = b"\x1A\x45\xDF\xA3\x01\0\0\0\0\0\0\x0e\x42\x82\x01\0\0\0\0\0\0\x04webm\x18\x53\x80\x67\x01\xff\xff\xff\xff\xff\xff\xff";
        assert_eq!(decode_webm(&STANDARD.encode(webm)).unwrap(), webm);
    }

    #[test]
    fn skips_void_and_crc_before_the_webm_segment() {
        let (header, segment) = TEST_WEBM.split_at(12);
        let void = b"\xec\x84\x18\x53\x80\x67";
        let crc = b"\xbf\x84\x12\x34\x56\x78";
        for padding in [
            void.to_vec(),
            crc.to_vec(),
            [void.as_slice(), crc, void].concat(),
        ] {
            let webm = [header, &padding, segment].concat();
            assert_eq!(decode_webm(&STANDARD.encode(&webm)).unwrap(), webm);
        }
        for tail in [
            b"\xec\xff\x18\x53\x80\x67\xff".as_slice(), // Unknown-sized Void
            b"\xbf\x84\x12",                            // Truncated CRC-32
            b"\xec\x01\xff\xff\xff\xff\xff\xff\xfe",    // Huge known size
            void, // Segment ID bytes are only inside the Void payload
        ] {
            let webm = [header, tail].concat();
            assert!(decode_webm(&STANDARD.encode(webm)).is_err());
        }
    }

    #[test]
    fn validates_and_writes_webm_to_an_absolute_video_path() {
        let directory = tempdir().unwrap();
        let path = directory.path().join("recording.webm");
        let content = decode_webm(&STANDARD.encode(TEST_WEBM)).unwrap();
        write_video(&path, &content).unwrap();
        assert_eq!(fs::read(&path).unwrap(), TEST_WEBM);
        assert!(write_video(Path::new("recording.webm"), &content).is_err());
        assert!(write_video(&path.with_extension("mp4"), &content).is_err());
        assert!(write_video(
            &directory.path().join("..").join("recording.webm"),
            &content
        )
        .is_err());
        assert!(decode_webm("not base64!").is_err());
        assert!(decode_webm(&STANDARD.encode(&TEST_WEBM[..12])).is_err());
        assert!(decode_webm(
            &STANDARD.encode(b"\x1A\x45\xDF\xA3\x87\x42\x82\x84mp4!\x18\x53\x80\x67\xff")
        )
        .is_err());
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinked_webm_destinations() {
        let directory = tempdir().unwrap();
        let target = directory.path().join("original.webm");
        let link = directory.path().join("recording.webm");
        fs::write(&target, b"original").unwrap();
        std::os::unix::fs::symlink(&target, &link).unwrap();
        assert!(write_video(&link, TEST_WEBM).is_err());
        assert_eq!(fs::read(target).unwrap(), b"original");
    }

    #[test]
    fn accepts_normal_relative_paths() {
        assert_eq!(
            sanitize_relative_path("reports/optics.md").unwrap(),
            Path::new("reports").join("optics.md")
        );
        assert_eq!(
            sanitize_relative_path(r"assets\stereo.png").unwrap(),
            Path::new("assets").join("stereo.png")
        );
    }

    #[test]
    fn rejects_parent_components() {
        for path in [
            "..",
            "../secret",
            "assets/../secret",
            r"assets\..\secret",
            "assets/.. /secret",
        ] {
            assert!(sanitize_relative_path(path).is_err(), "{path}");
        }
    }

    #[test]
    fn rejects_absolute_and_drive_qualified_paths() {
        for path in [
            "/tmp/file",
            r"\file",
            r"C:\file",
            "C:file",
            r"\\server\share\file",
        ] {
            assert!(sanitize_relative_path(path).is_err(), "{path}");
        }
    }

    #[test]
    fn writes_text_and_base64_png_into_the_selected_directory() {
        let directory = tempdir().unwrap();
        let png = include_bytes!("../icons/icon.png");
        let files = prepare_bundle(vec![
            BundleFile {
                relative_path: "README.md".into(),
                content: "# VR Forge\n".into(),
                is_base64: false,
            },
            BundleFile {
                relative_path: "assets/stereo.png".into(),
                content: STANDARD.encode(png),
                is_base64: true,
            },
        ])
        .unwrap();

        write_bundle(directory.path(), &files).unwrap();
        assert_eq!(
            fs::read_to_string(directory.path().join("README.md")).unwrap(),
            "# VR Forge\n"
        );
        assert_eq!(
            fs::read(directory.path().join("assets/stereo.png")).unwrap(),
            png
        );
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinked_bundle_directories() {
        let directory = tempdir().unwrap();
        let outside = tempdir().unwrap();
        std::os::unix::fs::symlink(outside.path(), directory.path().join("assets")).unwrap();
        let files = vec![(PathBuf::from("assets/image.png"), vec![1, 2, 3])];

        assert!(write_bundle(directory.path(), &files).is_err());
        assert!(!outside.path().join("image.png").exists());
    }

    #[test]
    fn workspace_json_can_be_created_and_replaced() {
        let directory = tempdir().unwrap();
        let path = directory.path().join("workspace.json");

        assert_eq!(load_workspace(&path).unwrap().data, None);
        for mut data in [json!({"progress": [1, 2]}), json!({"progress": [3]})] {
            write_atomically(&path, &serde_json::to_vec(&data).unwrap()).unwrap();
            data["schemaVersion"] = json!(2);
            assert_eq!(load_workspace(&path).unwrap().data, Some(data));
        }
    }
    #[test]
    fn migrates_unversioned_workspace_to_v2_without_data_loss() {
        for version in [None, Some(1)] {
            let directory = tempdir().unwrap();
            let path = directory.path().join("workspace.json");
            let mut data = json!({"profile":{"name":"作者"}, "extra":{"nested":[true,42]}});
            if let Some(v) = version {
                data["schemaVersion"] = json!(v);
            }
            let original = serde_json::to_vec(&data).unwrap();
            fs::write(&path, &original).unwrap();
            data["schemaVersion"] = json!(2);
            for _ in 0..2 {
                assert_eq!(load_workspace(&path).unwrap().data.as_ref(), Some(&data));
            }
            assert_eq!(
                serde_json::from_slice::<Value>(&fs::read(&path).unwrap()).unwrap(),
                data
            );
            let copies = backups(directory.path()).unwrap();
            assert_eq!(copies.len(), 1);
            assert_eq!(fs::read(&copies[0]).unwrap(), original);
        }
    }

    #[test]
    fn keeps_n_backups_and_restores_the_latest_valid_one() {
        let directory = tempdir().unwrap();
        let path = directory.path().join("workspace.json");
        for i in 0..9 {
            save_workspace(&path, json!({"progress":i}), 3).unwrap();
        }
        let copies = backups(directory.path()).unwrap();
        assert_eq!(copies.len(), 3);
        fs::write(&copies[0], b"broken").unwrap();
        fs::write(&path, br#"{"snapshots":{}}"#).unwrap();
        let recovered = load_workspace(&path).unwrap();
        assert!(recovered.warning.is_some());
        assert_eq!(recovered.data.unwrap()["progress"], 6);
        assert_eq!(load_workspace(&path).unwrap().data.unwrap()["progress"], 6);
    }

    #[test]
    fn quarantines_a_corrupt_workspace_instead_of_overwriting() {
        let directory = tempdir().unwrap();
        let path = directory.path().join("workspace.json");
        fs::write(&path, b"{broken").unwrap();
        let result = load_workspace(&path).unwrap();
        assert!(result.warning.is_some() && result.data.is_none());
        assert!(!path.exists());
        save_workspace(&path, json!({}), 5).unwrap();
        let file = fs::read_dir(directory.path().join("quarantine"))
            .unwrap()
            .next()
            .unwrap()
            .unwrap();
        assert!(file
            .file_name()
            .to_str()
            .unwrap()
            .ends_with(".corrupt.json"));
        assert_eq!(fs::read(file.path()).unwrap(), b"{broken");
    }

    #[test]
    fn moves_embedded_png_to_asset_files_and_keeps_references() {
        let directory = tempdir().unwrap();
        let path = directory.path().join("workspace.json");
        let png = include_bytes!("../icons/icon.png");
        let url = format!("{PNG_PREFIX}{}", STANDARD.encode(png));
        let mut data = json!({"snapshots":[{"id":"../unsafe","pngBase64":url}], "artifacts":[{"snapshotIds":["../unsafe"]}]});
        fs::write(&path, data.to_string()).unwrap();
        data["schemaVersion"] = json!(2);
        assert_eq!(load_workspace(&path).unwrap().data.as_ref(), Some(&data));
        let disk: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
        let reference = disk["snapshots"][0]["pngBase64"].as_str().unwrap();
        assert!(reference.starts_with("asset:snapshots/"));
        assert_eq!(
            fs::read(directory.path().join("assets").join(&reference[6..])).unwrap(),
            png
        );
        save_workspace(&path, data.clone(), 5).unwrap();
        assert_eq!(load_workspace(&path).unwrap().data, Some(data));
    }

    #[test]
    fn rejects_asset_traversal_and_invalid_base64_before_replacing_workspace() {
        let directory = tempdir().unwrap();
        let path = directory.path().join("workspace.json");
        fs::write(&path, b"{}").unwrap();
        for value in [
            "asset:snapshots/../x.png",
            "asset:/tmp/x.png",
            r"asset:C:\x.png",
            "data:image/png;base64,!",
            "data:image/png;base64,YQ==",
        ] {
            assert!(save_workspace(&path, json!({"snapshots":[{"pngBase64":value}]}), 5).is_err());
            assert_eq!(fs::read(&path).unwrap(), b"{}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symlinked_asset_directories_and_files() {
        use std::os::unix::fs::symlink;
        let directory = tempdir().unwrap();
        let outside = tempdir().unwrap();
        let path = directory.path().join("workspace.json");
        let assets = directory.path().join("assets");
        let url = format!(
            "{PNG_PREFIX}{}",
            STANDARD.encode(include_bytes!("../icons/icon.png"))
        );
        let data = json!({"snapshots":[{"pngBase64":url}]});
        symlink(outside.path(), &assets).unwrap();
        assert!(save_workspace(&path, data.clone(), 5).is_err());
        assert_eq!(fs::read_dir(outside.path()).unwrap().count(), 0);
        fs::remove_file(&assets).unwrap();
        save_workspace(&path, data.clone(), 5).unwrap();
        let asset = fs::read_dir(assets.join("snapshots"))
            .unwrap()
            .next()
            .unwrap()
            .unwrap()
            .path();
        let target = outside.path().join("out.png");
        fs::rename(&asset, &target).unwrap();
        symlink(target, asset).unwrap();
        assert!(save_workspace(&path, data, 5).is_err());
        assert!(load_workspace(&path).unwrap().data.is_none());
    }

    #[test]
    fn protects_future_versions_from_migration_and_autosave() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("workspace.json");
        let raw = br#"{"schemaVersion":3,"newField":true}"#;
        fs::write(&path, raw).unwrap();
        assert!(load_workspace(&path).is_err());
        assert!(save_workspace(&path, json!({}), BACKUP_COUNT).is_err());
        assert_eq!(fs::read(&path).unwrap(), raw);
        assert!(!dir.path().join("quarantine").exists());
    }

    #[test]
    fn recovers_an_older_image_when_the_newer_asset_is_damaged() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("workspace.json");
        let mut bytes = include_bytes!("../icons/icon.png").to_vec();
        let snapshot = |png: &[u8]| json!({"snapshots":[{"id":"same","pngBase64":format!("{PNG_PREFIX}{}", STANDARD.encode(png))}],"schemaVersion":2});
        let old = snapshot(&bytes);
        save_workspace(&path, old.clone(), BACKUP_COUNT).unwrap();
        bytes.push(0);
        for _ in 0..2 {
            save_workspace(&path, snapshot(&bytes), BACKUP_COUNT).unwrap();
        }
        fs::write(
            asset_path(dir.path(), &png_id(&bytes), false).unwrap(),
            b"broken",
        )
        .unwrap();
        assert_eq!(load_workspace(&path).unwrap().data, Some(old));
    }
}

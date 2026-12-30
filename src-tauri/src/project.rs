use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashSet},
    fs,
    io::{self, Read, Write},
    path::{Component, Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

const SCAN_LIMIT: usize = 20_000;
const SCAN_TIME: Duration = Duration::from_secs(10);
const LARGE_TEXTURE: u64 = 4 * 1024 * 1024;
const CONFIG_LIMIT: u64 = 2 * 1024 * 1024;
const PROJECT_ZIP_LIMIT: usize = 16 * 1024 * 1024;
const BACKUPS: &str = ".vr-forge-backups";
const ROLLED_BACK: &str = "rolled-back";
const IGNORED: &[&str] = &[
    BACKUPS,
    "Library",
    "Temp",
    "Intermediate",
    "Saved",
    "node_modules",
    ".git",
    "target",
];

#[derive(Default)]
pub(crate) struct ProjectSelection {
    export: Mutex<Option<Directory>>,
    unity_preview: Arc<Mutex<Option<(PathBuf, String)>>>,
    audit: Arc<Mutex<Option<Directory>>>,
}

#[derive(Default)]
pub(crate) struct ProjectScanState(Mutex<Option<Arc<AtomicBool>>>);

#[derive(Default, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectAuditReport {
    project_name: String,
    engines: Vec<&'static str>,
    files_scanned: usize,
    limit: Option<&'static str>,
    skipped_entries: usize,
    unity_packages: BTreeMap<&'static str, String>,
    unity_settings: BTreeMap<String, String>,
    godot_settings: BTreeMap<String, String>,
    unreal_settings: BTreeMap<String, String>,
    blend_files: usize,
    texture_count: usize,
    large_texture_count: usize,
    large_textures: Vec<Texture>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
struct Texture {
    relative_path: String,
    bytes: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ExportFile {
    relative_path: String,
    content: String,
}

fn safe_root(path: &Path) -> Result<PathBuf, String> {
    if !path.is_absolute() || path.components().any(|part| part == Component::ParentDir) {
        return Err("An absolute project directory is required".into());
    }
    for ancestor in path.ancestors().filter(|part| !part.as_os_str().is_empty()) {
        let meta = fs::symlink_metadata(ancestor).map_err(|err| err.to_string())?;
        if !meta.is_dir() || crate::storage::is_link(&meta) {
            return Err(format!("Unsafe directory: {}", ancestor.display()));
        }
    }
    Ok(path.components().collect())
}

fn check_path(root: &Path, path: &Path) -> io::Result<fs::Metadata> {
    let relative = path.strip_prefix(root).map_err(io::Error::other)?;
    let mut cursor = root.to_path_buf();
    let mut meta = fs::symlink_metadata(&cursor)?;
    if !meta.is_dir() || crate::storage::is_link(&meta) {
        return Err(io::Error::other("Project root changed"));
    }
    for part in relative.components() {
        if !matches!(part, Component::Normal(_)) || !meta.is_dir() {
            return Err(io::Error::other("Invalid project path"));
        }
        cursor.push(part);
        meta = fs::symlink_metadata(&cursor)?;
        if crate::storage::is_link(&meta) {
            return Err(io::Error::other("Project links are skipped"));
        }
    }
    Ok(meta)
}

struct Directory {
    path: PathBuf,
    #[cfg(target_os = "linux")]
    handle: fs::File,
    #[cfg(windows)]
    handles: Vec<fs::File>,
}

impl Directory {
    fn open_tree(path: &Path) -> io::Result<Self> {
        let mut ancestors: Vec<_> = path.ancestors().filter(|path| path.has_root()).collect();
        let base = ancestors
            .pop()
            .ok_or_else(|| io::Error::other("Missing filesystem root"))?;
        let mut directory = Self::open(base.to_path_buf(), base, None)?;
        while let Some(ancestor) = ancestors.pop() {
            directory = directory.child(
                ancestor
                    .file_name()
                    .ok_or_else(|| io::Error::other("Invalid ancestor"))?,
                false,
            )?;
        }
        Ok(directory)
    }

    fn open(path: PathBuf, access_path: &Path, parent: Option<&Self>) -> io::Result<Self> {
        #[cfg(target_os = "linux")]
        let handle = {
            let before = fs::symlink_metadata(access_path)?;
            if !before.is_dir() || crate::storage::is_link(&before) {
                return Err(io::Error::other("Unsafe project directory"));
            }
            let handle = open_project_entry(access_path)?;
            let opened = handle.metadata()?;
            if !opened.is_dir() || !same_inode(&before, &opened) {
                return Err(io::Error::other("Project directory changed while opening"));
            }
            handle
        };
        #[cfg(windows)]
        let handles = {
            use std::os::windows::fs::OpenOptionsExt;
            const READ_ATTRIBUTES: u32 = 0x80;
            const SHARE_READ_WRITE: u32 = 3;
            const OPEN_DIRECTORY_NO_REPARSE: u32 = 0x0220_0000;
            // Keep the chain open without FILE_SHARE_DELETE while using a pathname.
            let handle = fs::OpenOptions::new()
                .access_mode(READ_ATTRIBUTES)
                .share_mode(SHARE_READ_WRITE)
                .custom_flags(OPEN_DIRECTORY_NO_REPARSE)
                .open(access_path)?;
            let meta = handle.metadata()?;
            if !meta.is_dir() || crate::storage::is_link(&meta) {
                return Err(io::Error::other("Unsafe project directory"));
            }
            let mut handles = Vec::new();
            if let Some(parent) = parent {
                for handle in &parent.handles {
                    handles.push(handle.try_clone()?);
                }
            }
            handles.push(handle);
            handles
        };
        #[cfg(not(any(target_os = "linux", windows)))]
        {
            let meta = fs::symlink_metadata(access_path)?;
            if !meta.is_dir() || crate::storage::is_link(&meta) {
                return Err(io::Error::other("Unsafe project directory"));
            }
        }
        #[cfg(not(windows))]
        let _ = parent;
        Ok(Self {
            path,
            #[cfg(target_os = "linux")]
            handle,
            #[cfg(windows)]
            handles,
        })
    }

    fn access_path(&self) -> PathBuf {
        #[cfg(target_os = "linux")]
        {
            use std::os::fd::AsRawFd;
            Path::new("/proc/self/fd").join(self.handle.as_raw_fd().to_string())
        }
        #[cfg(not(target_os = "linux"))]
        self.path.clone()
    }

    fn child(&self, name: &std::ffi::OsStr, create: bool) -> io::Result<Self> {
        let access_path = self.access_path().join(name);
        if create {
            self.check_location()?;
            match fs::create_dir(&access_path) {
                Ok(()) => {}
                Err(err) if err.kind() == io::ErrorKind::AlreadyExists => {}
                Err(err) => return Err(err),
            }
        }
        Self::open(self.path.join(name), &access_path, Some(self))
    }

    fn duplicate(&self) -> io::Result<Self> {
        Ok(Self {
            path: self.path.clone(),
            #[cfg(target_os = "linux")]
            handle: self.handle.try_clone()?,
            #[cfg(windows)]
            handles: self
                .handles
                .iter()
                .map(fs::File::try_clone)
                .collect::<io::Result<_>>()?,
        })
    }

    fn check_location(&self) -> io::Result<()> {
        #[cfg(target_os = "linux")]
        if fs::read_link(self.access_path())? != self.path {
            return Err(io::Error::other("Project directory moved"));
        }
        #[cfg(not(any(target_os = "linux", windows)))]
        safe_root(&self.path).map_err(io::Error::other)?;
        Ok(())
    }
}

#[cfg(target_os = "linux")]
fn same_inode(left: &fs::Metadata, right: &fs::Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    left.dev() == right.dev() && left.ino() == right.ino()
}

fn open_project_entry(path: &Path) -> io::Result<fs::File> {
    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(all(
        target_os = "linux",
        any(target_arch = "x86", target_arch = "x86_64", target_arch = "riscv64")
    ))]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(0x20000 | 0x800); // O_NOFOLLOW | O_NONBLOCK
    }
    #[cfg(all(target_os = "linux", any(target_arch = "arm", target_arch = "aarch64")))]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(0x8000 | 0x800); // O_NOFOLLOW | O_NONBLOCK
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        options.custom_flags(0x0020_0000); // FILE_FLAG_OPEN_REPARSE_POINT
    }
    options.open(path)
}

fn read_config(path: &Path, before: &fs::Metadata) -> io::Result<String> {
    String::from_utf8(read_bytes(path, before, CONFIG_LIMIT)?).map_err(io::Error::other)
}

fn read_bytes(path: &Path, before: &fs::Metadata, limit: u64) -> io::Result<Vec<u8>> {
    if before.len() > limit {
        return Err(io::Error::other("Oversized file"));
    }
    let content = read_prefix(path, before, limit + 1)?;
    if content.len() as u64 > limit {
        return Err(io::Error::other("Oversized file"));
    }
    Ok(content)
}

fn read_prefix(path: &Path, before: &fs::Metadata, limit: u64) -> io::Result<Vec<u8>> {
    if !before.is_file() || crate::storage::is_link(before) {
        return Err(io::Error::other("Unsupported or oversized file"));
    }
    let file = open_project_entry(path)?;
    let opened = file.metadata()?;
    if !opened.is_file() || crate::storage::is_link(&opened) {
        return Err(io::Error::other("Unsafe project file"));
    }
    #[cfg(target_os = "linux")]
    if !same_inode(before, &opened) {
        return Err(io::Error::other("Project file changed while opening"));
    }
    let mut content = Vec::new();
    file.take(limit).read_to_end(&mut content)?;
    Ok(content)
}

fn collect_settings(
    content: &str,
    keys: &[&str],
    separator: char,
    output: &mut BTreeMap<String, String>,
) {
    for line in content.lines() {
        if let Some((key, value)) = line.trim().split_once(separator) {
            if let Some(key) = keys
                .iter()
                .find(|candidate| candidate.eq_ignore_ascii_case(key.trim()))
            {
                let value: String = value
                    .split([';', '#'])
                    .next()
                    .unwrap_or_default()
                    .trim()
                    .chars()
                    .take(120)
                    .collect();
                if !value.is_empty() {
                    output.insert((*key).to_string(), value);
                }
            }
        }
    }
}

fn collect_unity_player(text: &str, settings: &mut BTreeMap<String, String>) {
    collect_settings(
        text,
        &["AndroidTargetArchitectures", "m_ActiveColorSpace"],
        ':',
        settings,
    );
    // Android also appears in other platform maps. Only read direct children of scriptingBackend.
    let mut backend_indent = None;
    let mut child_indent = None;
    for raw in text.lines() {
        let line = raw.split('#').next().unwrap_or_default().trim_end();
        if line.is_empty() {
            continue;
        }
        let indent = line.len() - line.trim_start().len();
        if line.trim_start() == "scriptingBackend:" {
            backend_indent = Some(indent);
            child_indent = None;
        } else if let Some(parent) = backend_indent {
            if indent <= parent {
                backend_indent = None;
            } else if indent == *child_indent.get_or_insert(indent) {
                if let Some(value) = line.trim_start().strip_prefix("Android:") {
                    if let Ok(value) = value.trim().parse::<u32>() {
                        settings.insert("scriptingBackend.Android".into(), value.to_string());
                    }
                }
            }
        }
    }
    for (key, label) in [
        ("scriptingBackend.Android", "Android IL2CPP"),
        ("AndroidTargetArchitectures", "Android ARM64"),
        ("m_ActiveColorSpace", "Linear Color Space"),
    ] {
        if let Some(value) = settings.get(key).and_then(|s| s.parse::<u32>().ok()) {
            let enabled = if key == "AndroidTargetArchitectures" {
                value & 2 != 0
            } else {
                value == 1
            };
            settings.insert(label.into(), enabled.to_string());
        }
    }
}

fn scan(
    root: &Path,
    max_files: usize,
    max_time: Duration,
    mut progress: impl FnMut(usize) -> bool,
) -> Result<ProjectAuditReport, String> {
    let start = Instant::now();
    let root = safe_root(root)?;
    let mut report = ProjectAuditReport {
        project_name: root
            .file_name()
            .unwrap_or(root.as_os_str())
            .to_string_lossy()
            .into_owned(),
        ..Default::default()
    };
    let root_dir = Directory::open_tree(&root).map_err(|err| err.to_string())?;
    let entries = fs::read_dir(root_dir.access_path()).map_err(|err| err.to_string())?;
    let mut directories = vec![(entries, root_dir)];
    let mut unity = false;
    let mut unreal = false;
    let mut godot = false;
    let mut last_progress = start
        .checked_sub(Duration::from_millis(100))
        .unwrap_or(start);
    while let Some((entries, directory)) = directories.last_mut() {
        if start.elapsed() >= max_time {
            report.limit = Some("time");
            break;
        }
        if last_progress.elapsed() >= Duration::from_millis(100) {
            if !progress(report.files_scanned) {
                report.limit = Some("canceled");
                break;
            }
            last_progress = Instant::now();
        }
        let entry = match entries.next() {
            Some(Ok(entry)) => entry,
            Some(Err(_)) => {
                report.skipped_entries += 1;
                continue;
            }
            None => {
                directories.pop();
                continue;
            }
        };
        let file_name = entry.file_name();
        let path = directory.path.join(&file_name);
        let access_path = directory.access_path().join(&file_name);
        let Ok(meta) = fs::symlink_metadata(&access_path) else {
            report.skipped_entries += 1;
            continue;
        };
        if crate::storage::is_link(&meta) || directory.check_location().is_err() {
            report.skipped_entries += 1;
            continue;
        }
        if meta.is_dir() {
            if !IGNORED
                .iter()
                .any(|name| file_name.eq_ignore_ascii_case(name))
            {
                match directory.child(&file_name, false).and_then(|child| {
                    child.check_location()?;
                    Ok((fs::read_dir(child.access_path())?, child))
                }) {
                    Ok(child) => directories.push(child),
                    Err(_) => report.skipped_entries += 1,
                }
            }
            continue;
        }
        if !meta.is_file() {
            continue;
        }
        if report.files_scanned >= max_files {
            report.limit = Some("files");
            break;
        }
        report.files_scanned += 1;
        let relative = path.strip_prefix(&root).map_err(|err| err.to_string())?;
        let extension = path
            .extension()
            .unwrap_or_default()
            .to_string_lossy()
            .to_ascii_lowercase();
        match extension.as_str() {
            "uproject" if relative.components().count() == 1 => unreal = true,
            "blend" => report.blend_files += 1,
            "png" | "jpg" | "jpeg" | "tga" | "tif" | "tiff" | "exr" | "hdr" | "dds" | "psd"
            | "webp" | "bmp" | "ktx" | "ktx2" => {
                report.texture_count += 1;
                if meta.len() > LARGE_TEXTURE {
                    report.large_texture_count += 1;
                    let texture = Texture {
                        relative_path: relative.to_string_lossy().replace('\\', "/"),
                        bytes: meta.len(),
                    };
                    report.large_textures.push(texture);
                }
            }
            _ => {}
        }
        let manifest = relative == Path::new("Packages/manifest.json");
        let config_name = path
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .to_ascii_lowercase();
        let settings = extension == "asset"
            && (relative.parent() == Some(Path::new("ProjectSettings"))
                || relative.starts_with("Assets")
                    && (config_name.contains("urp") || config_name.contains("xrgeneralsettings")));
        let unreal_config = relative == Path::new("Config/DefaultEngine.ini");
        let android = relative == Path::new("Assets/Plugins/Android/AndroidManifest.xml");
        let godot_config = relative == Path::new("project.godot");
        if manifest || settings || unreal_config || android || godot_config {
            unity |= manifest || settings || android;
            godot |= godot_config;
            unreal |= unreal_config;
            let Ok(content) = read_config(&access_path, &meta) else {
                report.skipped_entries += 1;
                continue;
            };
            if godot_config {
                collect_godot(&content, &mut report.godot_settings);
            } else if android {
                if collect_android(&content, &mut report.unity_settings).is_err() {
                    report.skipped_entries += 1;
                }
            } else if manifest {
                match serde_json::from_str::<serde_json::Value>(&content) {
                    Ok(data) if data["dependencies"].is_object() => {
                        for (label, package) in [
                            ("OpenXR", "com.unity.xr.openxr"),
                            ("XRI", "com.unity.xr.interaction.toolkit"),
                            ("URP", "com.unity.render-pipelines.universal"),
                        ] {
                            if let Some(version) = data["dependencies"][package].as_str() {
                                report
                                    .unity_packages
                                    .insert(label, version.chars().take(120).collect());
                            }
                        }
                    }
                    _ => report.skipped_entries += 1,
                }
            } else if settings {
                if relative == Path::new("ProjectSettings/ProjectSettings.asset") {
                    collect_unity_player(&content, &mut report.unity_settings);
                }
                collect_settings(
                    &content,
                    &[
                        "stereoRenderingPath",
                        "m_StereoRenderingPath",
                        "m_RenderMode",
                        "m_StereoRenderingMode",
                        "antiAliasing",
                        "m_MSAA",
                        "m_MSAASampleCount",
                    ],
                    ':',
                    &mut report.unity_settings,
                );
            } else {
                collect_settings(
                    &content,
                    &[
                        "vr.InstancedStereo",
                        "vr.MobileMultiView",
                        "r.MobileHDR",
                        "r.MobileMSAA",
                        "bInsightPassthroughEnabled",
                        "r.MSAACount",
                        "r.ForwardShading",
                    ],
                    '=',
                    &mut report.unreal_settings,
                );
            }
        }
    }
    if unity {
        report.engines.push("Unity");
    }
    if unreal {
        report.engines.push("Unreal");
    }
    if godot {
        report.engines.push("Godot");
    }
    if report.blend_files > 0 {
        report.engines.push("Blender");
    }
    if report.limit.is_none() && start.elapsed() >= max_time {
        report.limit = Some("time");
    }
    report.large_textures.sort_unstable_by(|a, b| {
        b.bytes
            .cmp(&a.bytes)
            .then_with(|| a.relative_path.cmp(&b.relative_path))
    });
    report.large_textures.truncate(50);
    Ok(report)
}

fn export_path(input: &str) -> Result<PathBuf, String> {
    let path = crate::storage::sanitize_relative_path(input)?;
    for part in input.split(['/', '\\']) {
        let stem = part
            .split('.')
            .next()
            .unwrap_or_default()
            .trim_end()
            .to_ascii_uppercase();
        if part.is_empty()
            || part == "."
            || part
                .chars()
                .any(|ch| ch.is_control() || "<>\"|?*".contains(ch))
            || matches!(
                stem.as_str(),
                "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
            )
            || (stem.starts_with("COM") || stem.starts_with("LPT"))
                && stem[3..].chars().count() == 1
                && stem[3..]
                    .chars()
                    .all(|ch| ch.is_ascii_digit() || "¹²³".contains(ch))
        {
            return Err(format!("Invalid export path: {input}"));
        }
    }
    Ok(path)
}

fn write_files(directory: &Directory, files: Vec<ExportFile>) -> Result<usize, String> {
    directory.check_location().map_err(|err| err.to_string())?;
    let root = &directory.path;
    let mut seen = HashSet::new();
    let mut prepared = Vec::new();
    for file in files {
        let relative = export_path(&file.relative_path)?;
        if !seen.insert(relative.to_string_lossy().to_lowercase()) {
            return Err("Duplicate export path".into());
        }
        let target = root.join(relative);
        for ancestor in target.ancestors().take_while(|path| *path != root) {
            match check_path(root, ancestor) {
                Ok(meta) if ancestor != target && meta.is_dir() => {}
                Err(err) if err.kind() == io::ErrorKind::NotFound => {}
                _ => {
                    return Err(format!(
                        "Export path already exists or is unsafe: {}",
                        ancestor.display()
                    ))
                }
            }
        }
        prepared.push((target, file.content));
    }
    for (target, _) in &prepared {
        if target
            .ancestors()
            .skip(1)
            .take_while(|path| *path != root)
            .any(|path| {
                seen.contains(
                    &path
                        .strip_prefix(root)
                        .unwrap()
                        .to_string_lossy()
                        .to_lowercase(),
                )
            })
        {
            return Err("An export file is also used as a directory".into());
        }
    }
    let mut staged = Vec::new();
    for (target, content) in prepared {
        let mut directory = directory.duplicate().map_err(|err| err.to_string())?;
        let relative = target.strip_prefix(root).map_err(|err| err.to_string())?;
        let mut components = relative.iter();
        let filename = components.next_back().ok_or("Missing export filename")?;
        for part in components {
            directory = directory.child(part, true).map_err(|err| err.to_string())?;
        }
        directory.check_location().map_err(|err| err.to_string())?;
        let access_path = directory.access_path();
        let mut temporary =
            tempfile::NamedTempFile::new_in(&access_path).map_err(|err| err.to_string())?;
        let destination = access_path.join(filename);
        temporary
            .write_all(content.as_bytes())
            .map_err(|err| err.to_string())?;
        temporary
            .as_file()
            .sync_all()
            .map_err(|err| err.to_string())?;
        staged.push((target, destination, temporary, directory));
    }
    let count = staged.len();
    for (index, (target, destination, temporary, directory)) in staged.into_iter().enumerate() {
        directory
            .check_location()
            .map_err(|err| format!("{index}/{count} files written: {err}"))?;
        temporary.persist_noclobber(&destination).map_err(|err| {
            format!(
                "{index}/{count} files written. Could not write {}: {err}",
                target.display()
            )
        })?;
    }
    Ok(count)
}

#[tauri::command]
pub(crate) async fn pick_project_directory(
    app: AppHandle,
    selection: State<'_, ProjectSelection>,
    for_export: Option<bool>,
) -> Result<Option<String>, String> {
    let folder = tauri::async_runtime::spawn_blocking(move || {
        let Some(folder) = app.dialog().file().blocking_pick_folder() else {
            return Ok(None);
        };
        let path = folder.into_path().map_err(|err| err.to_string())?;
        let path = safe_root(&path)?;
        Directory::open_tree(&path)
            .map(Some)
            .map_err(|err| err.to_string())
    })
    .await
    .map_err(|err| err.to_string())??;
    let path = folder.as_ref().map(|dir| dir.path.clone());
    let slot = if for_export.unwrap_or(true) {
        &selection.export
    } else {
        selection.audit.as_ref()
    };
    if folder.is_some() || for_export.unwrap_or(true) {
        *slot.lock().map_err(|err| err.to_string())? = folder;
    }
    Ok(path.map(|path| path.to_string_lossy().into_owned()))
}

#[tauri::command]
pub(crate) async fn scan_local_project(
    root_path: String,
    progress: Option<tauri::ipc::JavaScriptChannelId>,
    webview: tauri::Webview,
    state: State<'_, ProjectScanState>,
) -> Result<ProjectAuditReport, String> {
    let canceled = Arc::new(AtomicBool::new(false));
    {
        let mut active = state.0.lock().map_err(|err| err.to_string())?;
        if active.is_some() {
            return Err("A project scan is already running".into());
        }
        *active = Some(canceled.clone());
    }
    let progress = progress.map(|id| id.channel_on::<_, usize>(webview));
    let result = tauri::async_runtime::spawn_blocking(move || {
        scan(Path::new(&root_path), SCAN_LIMIT, SCAN_TIME, |count| {
            !canceled.load(Ordering::Acquire)
                && progress
                    .as_ref()
                    .is_none_or(|channel| channel.send(count).is_ok())
        })
    })
    .await;
    *state.0.lock().map_err(|err| err.to_string())? = None;
    result.map_err(|err| err.to_string())?
}

#[tauri::command]
pub(crate) fn cancel_project_scan(state: State<'_, ProjectScanState>) -> Result<(), String> {
    if let Some(canceled) = state.0.lock().map_err(|err| err.to_string())?.as_ref() {
        canceled.store(true, Ordering::Release);
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn write_project_files(
    target_dir: String,
    files: Vec<ExportFile>,
    selection: State<'_, ProjectSelection>,
) -> Result<usize, String> {
    let selected = selection
        .export
        .lock()
        .map_err(|err| err.to_string())?
        .take()
        .filter(|directory| directory.path == Path::new(&target_dir))
        .ok_or("Select the export directory with the folder picker first")?;
    tauri::async_runtime::spawn_blocking(move || write_files(&selected, files))
        .await
        .map_err(|err| err.to_string())?
}

fn collect_godot(text: &str, settings: &mut BTreeMap<String, String>) {
    let mut section = "";
    for line in text.trim_start_matches('\u{feff}').lines() {
        let line = line.split([';', '#']).next().unwrap_or_default().trim();
        if let Some(name) = line.strip_prefix('[').and_then(|s| s.strip_suffix(']')) {
            section = name;
        } else if let Some((key, value)) = line.split_once('=') {
            let key = if section.is_empty() {
                key.trim().to_owned()
            } else {
                format!("{section}/{}", key.trim())
            };
            if matches!(
                key.as_str(),
                "xr/openxr/enabled"
                    | "xr/shaders/enabled"
                    | "xr/openxr/foveation_level"
                    | "rendering/vrs/mode"
                    | "display/window/vsync/vsync_mode"
                    | "rendering/renderer/rendering_method"
                    | "rendering/renderer/rendering_method.mobile"
                    | "rendering/anti_aliasing/quality/msaa_3d"
            ) {
                settings.insert(
                    key,
                    value.trim().trim_matches('"').chars().take(120).collect(),
                );
            }
        }
    }
}

fn collect_android(text: &str, settings: &mut BTreeMap<String, String>) -> Result<(), String> {
    use quick_xml::events::Event;
    let mut reader = quick_xml::Reader::from_str(text);
    loop {
        match reader.read_event().map_err(|e| e.to_string())? {
            Event::Eof => return Ok(()),
            Event::Start(tag) | Event::Empty(tag)
                if matches!(
                    tag.name().as_ref(),
                    "uses-feature" | "uses-permission" | "uses-permission-sdk-23"
                ) =>
            {
                let mut name = None;
                let mut required = "true".to_string();
                for attr in tag.attributes() {
                    let attr = attr.map_err(|e| e.to_string())?;
                    let value = || attr.value.chars().take(128).collect::<String>();
                    match attr.key.as_ref() {
                        "android:name" => name = Some(value()),
                        "android:required" => required = value(),
                        _ => {}
                    }
                }
                if let Some(key) = name.filter(|key| {
                    key.starts_with("android.hardware.vr.")
                        || key.starts_with("android.software.xr.")
                        || key.starts_with("oculus.")
                        || key.starts_with("com.oculus.permission.")
                        || key.starts_with("org.khronos.openxr.")
                        || key.starts_with("android.permission.XR_")
                }) {
                    settings.insert(key, required);
                }
            }
            _ => {}
        }
    }
}

fn patch_path(name: &str) -> io::Result<PathBuf> {
    let path = export_path(name).map_err(io::Error::other)?;
    if path.iter().any(|part| part.eq_ignore_ascii_case(BACKUPS)) || name.len() > 1024 {
        return Err(io::Error::other("Invalid patch path"));
    }
    Ok(path)
}

fn patch_write_path(name: &str) -> io::Result<PathBuf> {
    match name {
        "Config/DefaultEngine.ini"
        | "project.godot"
        | "Assets/Plugins/Android/AndroidManifest.xml" => patch_path(name),
        _ => Err(io::Error::other("Unsupported patch target")),
    }
}

impl Directory {
    fn parent_for(&self, path: &Path, create: bool) -> io::Result<Self> {
        self.check_location()?;
        let mut dir = self.duplicate()?;
        for part in path
            .parent()
            .ok_or(io::Error::other("Missing parent"))?
            .iter()
        {
            dir = dir.child(part, create)?;
        }
        dir.check_location()?;
        Ok(dir)
    }

    fn read_patch_text(&self, name: &str) -> io::Result<Option<String>> {
        self.text(&patch_write_path(name)?)
    }

    fn text(&self, path: &Path) -> io::Result<Option<String>> {
        self.bytes(path, CONFIG_LIMIT)?
            .map(|bytes| {
                if bytes.contains(&0) {
                    return Err(io::Error::other("Binary project file"));
                }
                String::from_utf8(bytes).map_err(io::Error::other)
            })
            .transpose()
    }

    fn bytes(&self, path: &Path, limit: u64) -> io::Result<Option<Vec<u8>>> {
        self.check_location()?;
        let read = || {
            let dir = self.parent_for(path, false)?;
            let file = dir.access_path().join(path.file_name().unwrap());
            let bytes = read_bytes(&file, &fs::symlink_metadata(&file)?, limit)?;
            dir.check_location()?;
            Ok::<_, io::Error>(bytes)
        };
        match read() {
            Ok(text) => Ok(Some(text)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e),
        }
    }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupEntry {
    relative_path: String,
    original_hash: Option<String>,
    applied_hash: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    meta_guid: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PatchApplyResult {
    backup_id: String,
    applied_files: Vec<String>,
    created_files: Vec<String>,
}

fn digest(text: impl AsRef<[u8]>) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(text)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

struct Change {
    path: PathBuf,
    before: Option<Vec<u8>>,
    after: Option<Vec<u8>>,
}

impl Change {
    fn write(&self, root: &Directory, reverse: bool) -> io::Result<()> {
        let (expected, value) = if reverse {
            (&self.after, &self.before)
        } else {
            (&self.before, &self.after)
        };
        let dir = root.parent_for(&self.path, value.is_some())?;
        let target = dir.access_path().join(self.path.file_name().unwrap());
        let mut temp = None;
        if let Some(content) = value {
            let mut file = tempfile::NamedTempFile::new_in(dir.access_path())?;
            file.write_all(content)?;
            if expected.is_some() {
                let meta = fs::symlink_metadata(&target)?;
                if !meta.is_file()
                    || crate::storage::is_link(&meta)
                    || meta.permissions().readonly()
                {
                    return Err(io::Error::other("Unsafe or read-only target"));
                }
                file.as_file().set_permissions(meta.permissions())?;
            }
            file.as_file().sync_all()?;
            temp = Some(file);
        }
        if root.bytes(&self.path, expected.as_ref().map_or(0, |v| v.len() as u64))? != *expected {
            return Err(io::Error::other(
                "ファイルが変更されました。再確認してください。",
            ));
        }
        dir.check_location()?;
        match temp {
            None => fs::remove_file(target)?,
            Some(file) if expected.is_none() => {
                file.persist_noclobber(target)?;
            }
            Some(file) => {
                file.persist(target)?;
            }
        }
        Ok(())
    }
}

fn mark_rolled_back(backup: &Directory, marker: &str) -> io::Result<()> {
    Change {
        path: PathBuf::from(marker),
        before: None,
        after: Some(Vec::new()),
    }
    .write(backup, false)
}

fn commit_changes(
    root: &Directory,
    changes: &[Change],
    id: &str,
    unity_backup: Option<&Directory>,
) -> io::Result<()> {
    for (index, change) in changes.iter().enumerate() {
        if let Err(err) = change.write(root, false) {
            let mut failed = Vec::new();
            for previous in changes[..index].iter().rev() {
                if previous.write(root, true).is_err() {
                    failed.push(&previous.path);
                }
            }
            if failed.is_empty() {
                if let Some(backup) = unity_backup {
                    mark_rolled_back(backup, UNITY_ROLLED_BACK).map_err(|marker_err| {
                        io::Error::other(format!(
                            "{err} (backup: {id}, rollback marker: {marker_err})"
                        ))
                    })?;
                }
            }
            return Err(io::Error::other(format!(
                "{err} (backup: {id}, 復旧失敗: {failed:?})"
            )));
        }
    }
    Ok(())
}

fn apply(
    root: &Directory,
    files: Vec<ExportFile>,
    expected: Option<Vec<Option<String>>>,
) -> io::Result<PatchApplyResult> {
    if files.is_empty()
        || files.len() > 64
        || expected.as_ref().is_some_and(|v| v.len() != files.len())
    {
        return Err(io::Error::other("Invalid patch size"));
    }
    let mut changes = Vec::new();
    let mut paths = HashSet::<PathBuf>::new();
    for (i, file) in files.into_iter().enumerate() {
        let path = patch_write_path(&file.relative_path)?;
        let key = PathBuf::from(path.to_string_lossy().to_lowercase());
        if paths
            .iter()
            .any(|p| key.starts_with(p) || p.starts_with(&key))
            || file.content.len() as u64 > CONFIG_LIMIT
            || file.content.contains('\0')
        {
            return Err(io::Error::other("Conflicting or invalid patch file"));
        }
        paths.insert(key);
        let before = root.text(&path)?;
        if expected.as_ref().is_some_and(|v| v[i] != before) {
            return Err(io::Error::other(
                "プレビュー後に変更されました。再スキャンしてください。",
            ));
        }
        changes.push(Change {
            path,
            before: before.map(String::into_bytes),
            after: Some(file.content.into_bytes()),
        });
    }
    backup_and_apply(root, &changes, "")
}

fn unity_meta_guid(bytes: &[u8]) -> Option<&str> {
    let mut fields = std::str::from_utf8(bytes)
        .ok()?
        .lines()
        .filter_map(|line| line.strip_prefix("guid:"));
    let guid = fields.next()?.strip_prefix(' ')?;
    (fields.next().is_none() && guid.len() == 32 && guid.bytes().all(|b| b.is_ascii_hexdigit()))
        .then_some(guid)
}

fn change_manifest(changes: &[Change]) -> io::Result<String> {
    let entries: Vec<_> = changes
        .iter()
        .map(|change| {
            let applied = change.after.as_deref().expect("deployment has content");
            let relative_path = change.path.to_string_lossy().replace('\\', "/");
            BackupEntry {
                meta_guid: if relative_path.ends_with(".meta") {
                    unity_meta_guid(applied).map(str::to_owned)
                } else {
                    None
                },
                relative_path,
                original_hash: change.before.as_deref().map(digest),
                applied_hash: digest(applied),
            }
        })
        .collect();
    Ok(serde_json::to_string(&entries)?)
}

fn backup_and_apply(
    root: &Directory,
    changes: &[Change],
    prefix: &str,
) -> io::Result<PatchApplyResult> {
    let manifest = change_manifest(changes)?;
    let mut created_files = Vec::new();
    let mut applied_files = Vec::new();
    let backups = root.child(BACKUPS.as_ref(), true)?;
    let nonce = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(io::Error::other)?
        .as_nanos();
    let backup_id = format!("{prefix}{nonce}-{}", digest(&manifest));
    backups.check_location()?;
    fs::create_dir(backups.access_path().join(&backup_id))?;
    let backup = backups.child(backup_id.as_ref(), false)?;
    for (i, change) in changes.iter().enumerate() {
        let name = change.path.to_string_lossy().replace('\\', "/");
        if let Some(bytes) = &change.before {
            let originals = backup.child("original".as_ref(), true)?;
            let mut file = tempfile::NamedTempFile::new_in(originals.access_path())?;
            file.write_all(bytes)?;
            file.as_file().sync_all()?;
            originals.check_location()?;
            file.persist_noclobber(originals.access_path().join(i.to_string()))?;
        } else {
            created_files.push(name.clone());
        }
        applied_files.push(name);
    }
    // Publish the manifest last, after all originals are synced and persisted.
    Change {
        path: "manifest.json".into(),
        before: None,
        after: Some(manifest.into_bytes()),
    }
    .write(&backup, false)?;
    backup.check_location()?;
    let unity_backup = (prefix == UNITY_PREFIX).then_some(&backup);
    commit_changes(root, changes, &backup_id, unity_backup)?;
    Ok(PatchApplyResult {
        backup_id,
        applied_files,
        created_files,
    })
}

fn backup_id_parts(id: &str) -> Option<(u128, &str)> {
    let (timestamp, hash) = id.split_once('-')?;
    if timestamp.is_empty()
        || !timestamp.bytes().all(|c| c.is_ascii_digit())
        || hash.len() != 64
        || !hash.bytes().all(|c| c.is_ascii_hexdigit())
    {
        return None;
    }
    Some((timestamp.parse().ok()?, hash))
}

fn list_backups(root: &Directory) -> io::Result<Vec<String>> {
    pending_backups(root, "", ROLLED_BACK)
}

fn list_unity_backups(root: &Directory) -> io::Result<Vec<String>> {
    unity_root(root)?;
    pending_backups(root, UNITY_PREFIX, UNITY_ROLLED_BACK)
}

fn pending_backups(root: &Directory, prefix: &str, marker: &str) -> io::Result<Vec<String>> {
    root.check_location()?;
    let backups = match root.child(BACKUPS.as_ref(), false) {
        Ok(dir) => dir,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e),
    };
    let mut ids = Vec::new();
    for entry in fs::read_dir(backups.access_path())? {
        let entry = entry?;
        let Ok(id) = entry.file_name().into_string() else {
            continue;
        };
        let Some((timestamp, _)) = id.strip_prefix(prefix).and_then(backup_id_parts) else {
            continue;
        };
        let meta = fs::symlink_metadata(entry.path())?;
        if !meta.is_dir() || crate::storage::is_link(&meta) {
            continue;
        }
        let backup = backups.child(id.as_ref(), false)?;
        if backup.text(Path::new(marker))?.is_none()
            && backup.text(Path::new("manifest.json"))?.is_some()
        {
            ids.push((timestamp, id));
        }
    }
    backups.check_location()?;
    ids.sort_unstable_by(|a, b| b.cmp(a));
    Ok(ids.into_iter().map(|(_, id)| id).collect())
}

const UNITY_ROLLED_BACK: &str = ".rolled-back";
const UNITY_PREFIX: &str = "unity-deploy-";
const UNITY_LIMIT: u64 = 64 * 1024 * 1024;
#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UnityQuestAuditScan {
    truncated: bool,
    entries_scanned: usize,
    textures: Vec<QuestTexture>,
    materials: Vec<QuestMaterial>,
    audio: Vec<QuestFile>,
    meshes: Vec<QuestFile>,
    animators: Vec<QuestAnimator>,
    prefabs: Vec<QuestPrefab>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
struct QuestAnimator {
    relative_path: String,
    name: String,
    layer_count: usize,
    state_count: usize,
    any_state_transition_count: usize,
    write_defaults_on: usize,
    write_defaults_off: usize,
    parameter_count: usize,
    partial: bool,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
struct QuestPrefab {
    relative_path: String,
    name: String,
    has_avatar_descriptor: bool,
    phys_bone_count: usize,
    skinned_mesh_count: usize,
    mesh_renderer_count: usize,
    light_count: usize,
    particle_system_count: usize,
    partial: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct QuestFile {
    relative_path: String,
    bytes: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct QuestTexture {
    #[serde(flatten)]
    file: QuestFile,
    max_texture_size: u32,
    texture_compression: Option<u32>,
    mipmap_enabled: Option<bool>,
    android_overridden: bool,
    android_max_texture_size: Option<u32>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct QuestMaterial {
    relative_path: String,
    name: String,
    shader_name: String,
    incompatible: bool,
    unverified: bool,
}

fn quest_texture(file: QuestFile, text: &str) -> QuestTexture {
    let mut t = QuestTexture {
        file,
        max_texture_size: 0,
        texture_compression: None,
        mipmap_enabled: None,
        android_overridden: false,
        android_max_texture_size: None,
    };
    let mut target = "";
    let mut android_compression = None;
    for line in text.lines() {
        let Some((key, value)) = line.trim().trim_start_matches("- ").split_once(':') else {
            continue;
        };
        let v = value.trim();
        match key {
            "buildTarget" => target = v,
            "enableMipMap" | "mipmapEnabled" => {
                t.mipmap_enabled = match v {
                    "1" | "true" => Some(true),
                    "0" | "false" => Some(false),
                    _ => None,
                }
            }
            "maxTextureSize" if target == "Android" => t.android_max_texture_size = v.parse().ok(),
            "textureCompression" if target == "Android" => android_compression = v.parse().ok(),
            "overridden" if target == "Android" => t.android_overridden = matches!(v, "1" | "true"),
            "maxTextureSize" if matches!(target, "" | "DefaultTexturePlatform") => {
                t.max_texture_size = v.parse().unwrap_or_default()
            }
            "textureCompression" if matches!(target, "" | "DefaultTexturePlatform") => {
                t.texture_compression = v.parse().ok()
            }
            _ => {}
        }
    }
    if t.android_overridden {
        t.texture_compression = android_compression.or(t.texture_compression);
    }
    t
}

const BUILTIN_SHADER_GUID: &str = "0000000000000000f000000000000000";

fn builtin_shader_name(id: &str) -> &str {
    // Serialized fileIDs in Unity's unity_builtin_extra resources.
    match id {
        "7" => "Legacy Shaders/Diffuse",
        "45" => "Standard (Specular setup)",
        "46" => "Standard",
        "211" => "Particles/Standard Unlit",
        "10700" => "Mobile/Skybox",
        "10701" => "Mobile/VertexLit",
        "10703" => "Mobile/Diffuse",
        "10704" => "Mobile/Bumped Diffuse",
        "10705" => "Mobile/Bumped Specular",
        "10706" => "Mobile/Bumped Specular (1 Directional Realtime Light)",
        "10708" => "Mobile/Unlit (Supports Lightmap)",
        "10750" => "Unlit/Transparent",
        "10751" => "Unlit/Transparent Cutout",
        "10752" => "Unlit/Texture",
        "10753" => "Sprites/Default",
        "10755" => "Unlit/Color",
        "10770" => "UI/Default",
        _ => "",
    }
}

fn quest_material(path: String, text: &str) -> (String, QuestMaterial) {
    let mut name = "";
    let mut guid = "";
    let mut id = "";
    for line in text.lines().map(str::trim) {
        if let Some(value) = line.strip_prefix("m_Name:") {
            name = value.trim().trim_matches('"');
        } else if let Some(value) = line.strip_prefix("m_Shader:") {
            for field in value.trim().trim_matches(['{', '}']).split(',') {
                if let Some((key, v)) = field.trim().split_once(':') {
                    match key {
                        "guid" => guid = v.trim(),
                        "fileID" => id = v.trim(),
                        _ => {}
                    }
                }
            }
        }
    }
    let shader = if guid.eq_ignore_ascii_case(BUILTIN_SHADER_GUID) {
        builtin_shader_name(id)
    } else if !guid.is_empty() {
        ""
    } else if text.contains("_UseShadow") || text.contains("_MainTexHSVG") {
        "lilToon (推定)"
    } else if text.contains("_EnableOutlines") || text.contains("_PoiyomiVersion") {
        "Poiyomi (推定)"
    } else {
        ""
    };
    (
        if guid.len() == 32 {
            guid.to_ascii_lowercase()
        } else {
            String::new()
        },
        QuestMaterial {
            relative_path: path,
            name: name.chars().take(256).collect(),
            shader_name: shader.into(),
            incompatible: false,
            unverified: shader.is_empty(),
        },
    )
}

const QUEST_YAML_LIMIT: u64 = 512 * 1024;

fn unity_documents(text: &str, partial: bool) -> Vec<&str> {
    let text = if partial {
        &text[..text.rfind('\n').map_or(0, |i| i + 1)]
    } else {
        text
    };
    let mut docs = Vec::new();
    let mut start = None;
    let mut offset = 0;
    for line in text.split_inclusive('\n') {
        if line.starts_with("--- !u!") {
            if let Some(previous) = start {
                docs.push(&text[previous..offset]);
            }
            start = Some(offset);
        }
        offset += line.len();
    }
    if let Some(previous) = start {
        docs.push(&text[previous..]);
    }
    docs
}

fn indent_of(line: &str) -> usize {
    line.len() - line.trim_start().len()
}

fn is_unity_doc(doc: &str, token: &str, class: &str) -> bool {
    let mut lines = doc
        .lines()
        .filter(|line| !line.trim().is_empty() && !line.trim_start().starts_with('#'))
        .peekable();
    let header = lines.next_if(|line| line.starts_with("--- !u!"));
    header.and_then(|line| line.split_whitespace().nth(1)) == Some(token)
        || lines.next().is_some_and(|line| line.trim_end() == class)
}

fn count_yaml_list(doc: &str, key: &str, prefixes: &[&str]) -> usize {
    let mut lines = doc.lines();
    while let Some(line) = lines.next() {
        let trimmed = line.trim_start();
        let Some(rest) = trimmed
            .strip_prefix(key)
            .and_then(|rest| rest.strip_prefix(':'))
        else {
            continue;
        };
        if matches!(rest.trim(), "[]" | "[ ]") {
            return 0;
        }
        let key_indent = indent_of(line);
        let mut list_indent = None;
        let mut count = 0;
        for sub in lines.by_ref() {
            let item = sub.trim_start();
            if item.is_empty() {
                continue;
            }
            let indent = indent_of(sub);
            let is_item = item.starts_with("- ") || item == "-";
            let item_indent = match list_indent {
                Some(existing) => existing,
                None => {
                    if !is_item || indent < key_indent {
                        break;
                    }
                    list_indent = Some(indent);
                    indent
                }
            };
            if indent < item_indent || (indent == key_indent && !is_item) {
                break;
            }
            if indent == item_indent && is_item && prefixes.iter().any(|p| item.starts_with(p)) {
                count += 1;
            }
        }
        return count;
    }
    0
}

fn quest_file_stem(filename: &str) -> String {
    let stem = Path::new(filename)
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or(filename);
    stem.chars().take(256).collect()
}

fn unity_direct_fields(doc: &str) -> impl Iterator<Item = (&str, &str)> {
    let mut fields = doc
        .lines()
        .skip(1)
        .filter(|line| !line.trim().is_empty() && !line.trim_start().starts_with('#'))
        .peekable();
    fields.next_if(|line| indent_of(line) == 0);
    let indent = fields.peek().map_or(0, |line| indent_of(line));
    fields
        .take_while(move |line| indent > 0 && indent_of(line) >= indent)
        .filter(move |line| indent_of(line) == indent)
        .filter_map(|line| line.split_once(':'))
        .map(|(key, value)| (key.trim(), value.trim()))
}

fn unquote_yaml_scalar(value: &str) -> Option<String> {
    let value = value.trim();
    match value.as_bytes() {
        [b'\'', .., b'\''] => {
            let inner = &value[1..value.len() - 1];
            if inner.replace("''", "").contains('\'') {
                return None;
            }
            Some(inner.replace("''", "'"))
        }
        [b'"', .., b'"'] => decode_yaml_string(&value[1..value.len() - 1]),
        [b'\'' | b'"', ..] => None,
        _ => Some(value.to_owned()),
    }
}

fn decode_yaml_string(value: &str) -> Option<String> {
    fn hex(chars: &mut std::str::Chars<'_>, digits: usize) -> Option<u32> {
        (0..digits).try_fold(0, |n, _| Some(n * 16 + chars.next()?.to_digit(16)?))
    }

    let mut decoded = String::with_capacity(value.len());
    let mut chars = value.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            decoded.push(c);
            continue;
        }
        decoded.push(match chars.next()? {
            '"' => '"',
            '\\' => '\\',
            'n' => '\n',
            't' => '\t',
            'r' => '\r',
            'x' => char::from_u32(hex(&mut chars, 2)?)?,
            'U' => char::from_u32(hex(&mut chars, 8)?)?,
            'u' => {
                let first = hex(&mut chars, 4)?;
                if (0xd800..=0xdbff).contains(&first) {
                    if chars.next()? != '\\' || chars.next()? != 'u' {
                        return None;
                    }
                    let second = hex(&mut chars, 4)?;
                    char::decode_utf16([first as u16, second as u16])
                        .next()?
                        .ok()?
                } else {
                    char::from_u32(first)?
                }
            }
            _ => return None,
        });
    }
    Some(decoded)
}

fn quest_animator(
    relative_path: String,
    stem: String,
    text: &str,
    partial: bool,
) -> QuestAnimator {
    let mut name = None;
    let mut layer_count = 0;
    let mut state_count = 0;
    let mut any_state_transition_count = 0;
    let mut write_defaults_on = 0;
    let mut write_defaults_off = 0;
    let mut parameter_count = 0;
    for doc in unity_documents(text, partial) {
        if is_unity_doc(doc, "!u!91", "AnimatorController:") {
            if name.is_none() {
                name = unity_direct_fields(doc)
                    .find(|(key, _)| *key == "m_Name")
                    .and_then(|(_, value)| unquote_yaml_scalar(value))
                    .filter(|value| !value.is_empty())
                    .map(|value| value.chars().take(256).collect());
            }
            layer_count += count_yaml_list(
                doc,
                "m_AnimatorLayers",
                &["- serializedVersion:", "- m_Name:"],
            );
            parameter_count += count_yaml_list(doc, "m_AnimatorParameters", &["- m_Name:"]);
        } else if is_unity_doc(doc, "!u!1102", "AnimatorState:") {
            state_count += 1;
            for line in doc.lines() {
                if let Some(value) = line.trim_start().strip_prefix("m_WriteDefaultValues:") {
                    match value.trim() {
                        "1" => write_defaults_on += 1,
                        "0" => write_defaults_off += 1,
                        _ => {}
                    }
                }
            }
        } else if is_unity_doc(doc, "!u!1107", "AnimatorStateMachine:") {
            any_state_transition_count += count_yaml_list(
                doc,
                "m_AnyStateTransitions",
                &["- {fileID:", "- fileID:"],
            );
        }
    }
    QuestAnimator {
        relative_path,
        name: name.unwrap_or(stem),
        layer_count,
        state_count,
        any_state_transition_count,
        write_defaults_on,
        write_defaults_off,
        parameter_count,
        partial,
    }
}

fn quest_prefab(
    relative_path: String,
    stem: String,
    text: &str,
    partial: bool,
) -> QuestPrefab {
    let mut has_avatar_descriptor = false;
    let mut phys_bone_count = 0;
    let mut skinned_mesh_count = 0;
    let mut mesh_renderer_count = 0;
    let mut light_count = 0;
    let mut particle_system_count = 0;
    for doc in unity_documents(text, partial) {
        if is_unity_doc(doc, "!u!137", "SkinnedMeshRenderer:") {
            skinned_mesh_count += 1;
        }
        if is_unity_doc(doc, "!u!23", "MeshRenderer:") {
            mesh_renderer_count += 1;
        }
        if is_unity_doc(doc, "!u!108", "Light:") {
            light_count += 1;
        }
        if is_unity_doc(doc, "!u!198", "ParticleSystem:") {
            particle_system_count += 1;
        }
        if !is_unity_doc(doc, "!u!114", "MonoBehaviour:") {
            continue;
        }

        let mut lip_sync = false;
        let mut custom_expressions_or_view_position = false;
        let mut pull = false;
        let mut spring = false;
        let mut stiffness = false;
        let mut phys_bone_class = false;
        for (key, value) in unity_direct_fields(doc) {
            match key {
                "baseAnimationLayers" => has_avatar_descriptor = true,
                "lipSync" => lip_sync = true,
                "customExpressions" | "ViewPosition" => custom_expressions_or_view_position = true,
                "pull" => pull = true,
                "spring" => spring = true,
                "stiffness" => stiffness = true,
                "m_EditorClassIdentifier" | "m_Name" => {
                    let Some(class) = unquote_yaml_scalar(value) else {
                        continue;
                    };
                    phys_bone_class |= class == "VRCPhysBone"
                        || class.ends_with("::VRCPhysBone")
                        || class.ends_with(".VRCPhysBone");
                }
                _ => {}
            }
        }
        has_avatar_descriptor |= lip_sync && custom_expressions_or_view_position;
        if phys_bone_class || (pull && spring && stiffness) {
            phys_bone_count += 1;
        }
    }
    QuestPrefab {
        relative_path,
        name: stem,
        has_avatar_descriptor,
        phys_bone_count,
        skinned_mesh_count,
        mesh_renderer_count,
        light_count,
        particle_system_count,
        partial,
    }
}

fn read_quest_yaml(path: &Path) -> io::Result<(String, bool)> {
    let meta = fs::symlink_metadata(path)?;
    if crate::storage::is_link(&meta) {
        return Ok((String::new(), false));
    }
    let mut data = read_prefix(path, &meta, QUEST_YAML_LIMIT + 1)?;
    let partial = data.len() as u64 > QUEST_YAML_LIMIT;
    data.truncate(QUEST_YAML_LIMIT as usize);
    Ok((
        String::from_utf8_lossy(&data)
            .trim_start_matches('\u{feff}')
            .to_owned(),
        partial,
    ))
}

fn quest_scan(
    root: &Directory,
    limit: usize,
    duration: Duration,
) -> io::Result<UnityQuestAuditScan> {
    const MIB: u64 = 1024 * 1024;
    const TEXT_LIMIT: u64 = 256 * 1024;
    let start = Instant::now();
    unity_root(root)?;
    let assets = root.child("Assets".as_ref(), false)?;
    let mut scan = UnityQuestAuditScan::default();
    let mut stack = Vec::new();
    // Visit Assets first. Both trees share the same entry and time budgets.
    match fs::symlink_metadata(root.access_path().join("Packages")) {
        Ok(meta) if meta.is_dir() && !crate::storage::is_link(&meta) => {
            match root
                .child("Packages".as_ref(), false)
                .and_then(|dir| Ok((fs::read_dir(dir.access_path())?, dir)))
            {
                Ok(next) => stack.push(next),
                Err(_) => scan.truncated = true,
            }
        }
        Err(e) if e.kind() != io::ErrorKind::NotFound => scan.truncated = true,
        _ => {}
    }
    stack.push((fs::read_dir(assets.access_path())?, assets));
    let mut shaders = BTreeMap::new();
    let mut pending = Vec::new();
    while let Some((entries, dir)) = stack.last_mut() {
        if scan.entries_scanned >= limit || start.elapsed() >= duration {
            scan.truncated = true;
            break;
        }
        let Some(entry) = entries.next() else {
            stack.pop();
            continue;
        };
        scan.entries_scanned += 1;
        let Ok(entry) = entry else {
            scan.truncated = true;
            continue;
        };
        let name = entry.file_name();
        let Some(filename) = name.to_str().filter(|s| !s.contains('\\')) else {
            scan.truncated = true;
            continue;
        };
        dir.check_location()?;
        let path = dir.access_path().join(&name);
        let Ok(meta) = fs::symlink_metadata(&path) else {
            scan.truncated = true;
            continue;
        };
        if crate::storage::is_link(&meta) {
            continue;
        }
        if meta.is_dir() {
            match dir
                .child(&name, false)
                .and_then(|child| Ok((fs::read_dir(child.access_path())?, child)))
            {
                Ok(next) => stack.push(next),
                Err(_) => scan.truncated = true,
            }
            continue;
        }
        if !meta.is_file() {
            continue;
        }
        let extension = path
            .extension()
            .and_then(|ext| ext.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase();
        if extension != "shader" && dir.path.starts_with(root.path.join("Packages")) {
            continue;
        }
        let relative_path = dir
            .path
            .join(&name)
            .strip_prefix(&root.path)
            .map_err(io::Error::other)?
            .to_string_lossy()
            .replace('\\', "/");
        let bytes = meta.len();
        let file = QuestFile {
            relative_path,
            bytes,
        };
        let mut read = |p: &Path, prefix: bool| -> String {
            if start.elapsed() >= duration {
                scan.truncated = true;
                return String::new();
            }
            let result = fs::symlink_metadata(p).and_then(|m| {
                if crate::storage::is_link(&m) {
                    return Ok(Vec::new());
                }
                if prefix {
                    read_prefix(p, &m, 8 * 1024)
                } else {
                    read_bytes(p, &m, TEXT_LIMIT)
                }
            });
            match result {
                Ok(data) => String::from_utf8_lossy(&data)
                    .trim_start_matches('\u{feff}')
                    .to_owned(),
                Err(e) if e.kind() == io::ErrorKind::NotFound => String::new(),
                Err(_) => {
                    scan.truncated = true;
                    String::new()
                }
            }
        };
        let companion = || path.with_file_name(format!("{filename}.meta"));
        match extension.as_str() {
            "shader" => {
                let source = read(&path, true);
                let info = read(&companion(), false);
                let shader = source.lines().find_map(|line| {
                    line.trim()
                        .strip_prefix("Shader")?
                        .trim_start()
                        .strip_prefix('"')?
                        .split_once('"')
                        .map(|(name, _)| name)
                        .filter(|s| !s.is_empty())
                });
                if let (Some(guid), Some(shader)) = (unity_meta_guid(info.as_bytes()), shader) {
                    shaders.insert(
                        guid.to_ascii_lowercase(),
                        shader.chars().take(256).collect::<String>(),
                    );
                }
            }
            "mat" => pending.push(quest_material(file.relative_path, &read(&path, false))),
            "png" | "jpg" | "jpeg" | "tga" | "psd" | "tif" | "tiff" => scan
                .textures
                .push(quest_texture(file, &read(&companion(), false))),
            "wav" | "aiff" if bytes >= MIB => scan.audio.push(file),
            "mp3" | "ogg" if bytes >= 2 * MIB => scan.audio.push(file),
            "fbx" | "obj" | "blend" if bytes >= 15 * MIB => scan.meshes.push(file),
            "controller" | "prefab" => {
                if start.elapsed() >= duration {
                    scan.truncated = true;
                    continue;
                }
                match read_quest_yaml(&path) {
                    Ok((text, partial)) => {
                        let stem = quest_file_stem(filename);
                        if extension == "controller" {
                            scan.animators.push(quest_animator(
                                file.relative_path,
                                stem,
                                &text,
                                partial,
                            ));
                        } else {
                            scan.prefabs.push(quest_prefab(
                                file.relative_path,
                                stem,
                                &text,
                                partial,
                            ));
                        }
                    }
                    Err(e) if e.kind() == io::ErrorKind::NotFound => {}
                    Err(_) => scan.truncated = true,
                }
            }
            _ => {}
        }
    }
    for (guid, mut mat) in pending {
        if guid != BUILTIN_SHADER_GUID {
            if let Some(shader) = shaders.get(&guid) {
                mat.shader_name.clone_from(shader);
                mat.unverified = false;
            }
        }
        mat.incompatible = !mat.unverified
            && !matches!(mat.shader_name.as_str(), "Sprites/Default" | "UI/Default")
            && !["VRChat/Mobile/", "Mobile/", "Unlit/"]
                .iter()
                .any(|p| mat.shader_name.starts_with(p) && mat.shader_name.len() > p.len());
        scan.materials.push(mat);
    }
    scan.materials
        .sort_by_key(|m| (!m.incompatible, !m.unverified));
    scan.textures
        .sort_by_key(|t| std::cmp::Reverse(t.file.bytes));
    // Prefer actionable settings even when large, already optimized sources fill the list.
    if scan.textures.len() > 100 {
        scan.textures.sort_by_key(|t| {
            let size = t
                .android_max_texture_size
                .filter(|_| t.android_overridden)
                .unwrap_or(t.max_texture_size);
            !(size > 1024
                || t.texture_compression == Some(0)
                || t.mipmap_enabled == Some(false)
                || (size == 0 && t.file.bytes >= LARGE_TEXTURE))
        });
        scan.textures.truncate(100);
        scan.textures
            .sort_by_key(|t| std::cmp::Reverse(t.file.bytes));
        scan.truncated = true;
    }
    scan.truncated |= scan.materials.len() > 100 || start.elapsed() >= duration;
    scan.materials.truncate(100);
    for files in [&mut scan.audio, &mut scan.meshes] {
        files.sort_by_key(|f| std::cmp::Reverse(f.bytes));
        scan.truncated |= files.len() > 50;
        files.truncate(50);
    }
    scan.animators.sort_by(|a, b| {
        let a_mix = a.write_defaults_on > 0 && a.write_defaults_off > 0;
        let b_mix = b.write_defaults_on > 0 && b.write_defaults_off > 0;
        b_mix
            .cmp(&a_mix)
            .then_with(|| {
                b.any_state_transition_count
                    .cmp(&a.any_state_transition_count)
            })
            .then_with(|| b.state_count.cmp(&a.state_count))
            .then_with(|| a.relative_path.cmp(&b.relative_path))
    });
    scan.truncated |= scan.animators.len() > 50;
    scan.animators.truncate(50);
    scan.prefabs.sort_by(|a, b| {
        let score = |p: &QuestPrefab| {
            p.light_count + p.phys_bone_count + p.skinned_mesh_count
        };
        b.has_avatar_descriptor
            .cmp(&a.has_avatar_descriptor)
            .then_with(|| score(b).cmp(&score(a)))
            .then_with(|| a.relative_path.cmp(&b.relative_path))
    });
    scan.truncated |= scan.prefabs.len() > 50;
    scan.prefabs.truncate(50);
    root.check_location()?;
    Ok(scan)
}

#[tauri::command(async)]
pub fn scan_unity_quest_audit(
    root_path: String,
    selection: State<'_, ProjectSelection>,
) -> Result<UnityQuestAuditScan, String> {
    let guard = selection.audit.lock().map_err(|e| e.to_string())?;
    let root = guard
        .as_ref()
        .filter(|d| d.path == Path::new(&root_path))
        .ok_or("監査するフォルダを再選択してください。")?;
    quest_scan(root, SCAN_LIMIT, SCAN_TIME).map_err(|e| e.to_string())
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DeployAssetFile {
    relative_path: String,
    bytes: Vec<u8>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UnityDeployPlanItem {
    relative_path: String,
    status: String,
    existing_bytes: Option<usize>,
    next_bytes: usize,
}

fn unity_root(root: &Directory) -> io::Result<()> {
    root.check_location()?;
    for name in ["Assets", "ProjectSettings"] {
        root.child(name.as_ref(), false).map_err(|_| {
            io::Error::other(
                "Assets と ProjectSettings がある Unity プロジェクトを選択してください。",
            )
        })?;
    }
    Ok(())
}

fn unity_path(name: &str, seen: &mut HashSet<PathBuf>) -> io::Result<PathBuf> {
    let path = patch_path(name)?;
    let key = PathBuf::from(name.to_lowercase());
    if !name.starts_with("Assets/VRForge/")
        || name.contains('\\')
        || name.contains("..")
        || !matches!(
            key.extension().and_then(|s| s.to_str()),
            Some("png" | "glb" | "cs" | "shader" | "json" | "md" | "txt" | "meta")
        )
        || seen
            .iter()
            .any(|other| key.starts_with(other) || other.starts_with(&key))
    {
        return Err(io::Error::other(format!(
            "配置先が無効または重複しています: {name}"
        )));
    }
    seen.insert(key);
    Ok(path)
}

fn unity_bytes(dir: &Directory, path: &Path, remaining: &mut u64) -> io::Result<Option<Vec<u8>>> {
    let value = dir.bytes(path, *remaining)?;
    *remaining -= value.as_ref().map_or(0, |v| v.len() as u64);
    Ok(value)
}

fn unity_changes(root: &Directory, files: Vec<DeployAssetFile>) -> io::Result<Vec<Change>> {
    unity_root(root)?;
    if !(1..=64).contains(&files.len())
        || files.iter().map(|f| f.bytes.len() as u64).sum::<u64>() > UNITY_LIMIT
    {
        return Err(io::Error::other(
            "配置できるのは 1〜64 ファイル、合計 64 MiB までです。",
        ));
    }
    let mut seen = HashSet::new();
    let mut remaining = UNITY_LIMIT;
    files
        .into_iter()
        .map(|file| {
            let path = unity_path(&file.relative_path, &mut seen)?;
            let before = unity_bytes(root, &path, &mut remaining)?;
            Ok(Change {
                path,
                before,
                after: Some(file.bytes),
            })
        })
        .collect()
}

fn unity_plan(changes: &[Change]) -> Vec<UnityDeployPlanItem> {
    changes
        .iter()
        .map(|change| UnityDeployPlanItem {
            relative_path: change.path.to_string_lossy().replace('\\', "/"),
            status: if change.before.is_none() {
                "create"
            } else if change.before == change.after {
                "unchanged"
            } else {
                "overwrite"
            }
            .into(),
            existing_bytes: change.before.as_ref().map(Vec::len),
            next_bytes: change.after.as_ref().map_or(0, Vec::len),
        })
        .collect()
}

fn deploy_unity(
    root: &Directory,
    mut changes: Vec<Change>,
    expected: &str,
) -> io::Result<PatchApplyResult> {
    if digest(change_manifest(&changes)?) != expected {
        return Err(io::Error::other(
            "プレビュー後に変更されました。配置内容を再確認してください。",
        ));
    }
    changes.retain(|change| change.before != change.after);
    if changes.is_empty() {
        return Err(io::Error::other("すべて配置済みです。"));
    }
    backup_and_apply(root, &changes, UNITY_PREFIX)
}

#[tauri::command]
pub(crate) async fn preview_unity_deploy(
    selection: State<'_, ProjectSelection>,
    root_path: String,
    files: Vec<DeployAssetFile>,
) -> Result<Vec<UnityDeployPlanItem>, String> {
    let preview = selection.unity_preview.clone();
    with_project(selection, root_path, move |root| {
        let changes = unity_changes(root, files)?;
        *preview
            .lock()
            .map_err(|_| io::Error::other("Preview unavailable"))? =
            Some((root.path.clone(), digest(change_manifest(&changes)?)));
        Ok(unity_plan(&changes))
    })
    .await
}

#[tauri::command]
pub(crate) async fn deploy_unity_assets(
    selection: State<'_, ProjectSelection>,
    root_path: String,
    files: Vec<DeployAssetFile>,
) -> Result<PatchApplyResult, String> {
    let preview = selection.unity_preview.clone();
    with_project(selection, root_path, move |root| {
        let (_, expected) = preview
            .lock()
            .map_err(|_| io::Error::other("Preview unavailable"))?
            .take()
            .filter(|(path, _)| path == &root.path)
            .ok_or_else(|| io::Error::other("配置内容を再確認してください。"))?;
        deploy_unity(root, unity_changes(root, files)?, &expected)
    })
    .await
}

#[tauri::command]
pub(crate) async fn list_unity_deploy_backups(
    selection: State<'_, ProjectSelection>,
    root_path: String,
) -> Result<Vec<String>, String> {
    with_project(selection, root_path, list_unity_backups).await
}

#[tauri::command]
pub(crate) async fn rollback_unity_deploy(
    selection: State<'_, ProjectSelection>,
    root_path: String,
    backup_id: String,
) -> Result<Vec<String>, String> {
    with_project(selection, root_path, move |root| {
        rollback_unity(root, &backup_id)
    })
    .await
}

fn rollback_unity(root: &Directory, id: &str) -> io::Result<Vec<String>> {
    unity_root(root)?;
    let suffix = id
        .strip_prefix(UNITY_PREFIX)
        .ok_or(io::Error::other("Invalid Unity backup ID"))?;
    restore_backup(root, id, suffix, true)
}

fn rollback(root: &Directory, id: &str) -> io::Result<Vec<String>> {
    restore_backup(root, id, id, false)
}

fn restore_backup(
    root: &Directory,
    id: &str,
    suffix: &str,
    unity: bool,
) -> io::Result<Vec<String>> {
    let marker = if unity {
        UNITY_ROLLED_BACK
    } else {
        ROLLED_BACK
    };
    let (_, hash) = backup_id_parts(suffix).ok_or(io::Error::other("Invalid backup ID"))?;
    root.check_location()?;
    let backup = root
        .child(BACKUPS.as_ref(), false)?
        .child(id.as_ref(), false)?;
    if backup.text(Path::new(marker))?.is_some() {
        return Ok(Vec::new());
    }
    let manifest = backup
        .text(Path::new("manifest.json"))?
        .ok_or(io::Error::other("Missing manifest"))?;
    if hash != digest(&manifest) {
        return Err(io::Error::other("Backup manifest changed"));
    }
    let entries: Vec<BackupEntry> = serde_json::from_str(&manifest)?;
    if entries.is_empty() || entries.len() > 64 {
        return Err(io::Error::other("Invalid manifest"));
    }
    let mut changes = Vec::new();
    let mut restored = Vec::new();
    let mut seen = HashSet::new();
    let mut current_budget = UNITY_LIMIT + 1024 * 1024;
    let mut original_budget = UNITY_LIMIT;
    for (i, entry) in entries.into_iter().enumerate() {
        let path = if unity {
            unity_path(&entry.relative_path, &mut seen)?
        } else {
            patch_write_path(&entry.relative_path)?
        };
        let before = if unity {
            unity_bytes(root, &path, &mut current_budget).map_err(|err| {
                io::Error::other(format!(
                    "配置後のファイルを確認できないため、復元を中止しました: {} ({err})",
                    entry.relative_path
                ))
            })?
        } else {
            root.text(&path)?.map(String::into_bytes)
        };
        let current_hash = before.as_deref().map(digest);
        if current_hash == entry.original_hash {
            continue;
        }
        // Unity may rewrite importer settings while preserving the asset GUID.
        if current_hash.as_deref() != Some(entry.applied_hash.as_str())
            && !(unity
                && entry.relative_path.ends_with(".meta")
                && entry
                    .meta_guid
                    .as_deref()
                    .is_some_and(|guid| before.as_deref().and_then(unity_meta_guid) == Some(guid)))
        {
            return Err(io::Error::other(format!(
                "適用後に変更されたため、復元を中止しました: {}",
                entry.relative_path
            )));
        }
        let after = if entry.original_hash.is_some() {
            let original = PathBuf::from(format!("original/{i}"));
            if unity {
                unity_bytes(&backup, &original, &mut original_budget)?
            } else {
                backup.text(&original)?.map(String::into_bytes)
            }
        } else {
            None
        };
        if after.as_deref().map(digest) != entry.original_hash {
            return Err(io::Error::other("Backup content changed"));
        }
        changes.push(Change {
            path,
            before,
            after,
        });
        restored.push(entry.relative_path);
    }
    commit_changes(root, &changes, id, None)?;
    mark_rolled_back(&backup, marker)?;
    Ok(restored)
}

async fn with_project<T: Send + 'static>(
    selection: State<'_, ProjectSelection>,
    path: String,
    action: impl FnOnce(&Directory) -> io::Result<T> + Send + 'static,
) -> Result<T, String> {
    let state = selection.inner().audit.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let guard = state.lock().map_err(|e| e.to_string())?;
        let dir = guard
            .as_ref()
            .filter(|d| d.path == Path::new(&path))
            .ok_or("監査するフォルダを再選択してください。")?;
        dir.check_location().map_err(|e| e.to_string())?;
        action(dir).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn read_project_text_file(
    selection: State<'_, ProjectSelection>,
    root_path: String,
    relative_path: String,
) -> Result<Option<String>, String> {
    with_project(selection, root_path, move |dir| {
        dir.read_patch_text(&relative_path)
    })
    .await
}

#[tauri::command]
pub(crate) async fn apply_project_patch(
    selection: State<'_, ProjectSelection>,
    root_path: String,
    files: Vec<ExportFile>,
    expected: Option<Vec<Option<String>>>,
) -> Result<PatchApplyResult, String> {
    with_project(selection, root_path, move |dir| apply(dir, files, expected)).await
}

#[tauri::command]
pub(crate) async fn list_project_patch_backups(
    selection: State<'_, ProjectSelection>,
    root_path: String,
) -> Result<Vec<String>, String> {
    with_project(selection, root_path, list_backups).await
}

#[tauri::command]
pub(crate) async fn rollback_project_patch(
    selection: State<'_, ProjectSelection>,
    root_path: String,
    backup_id: String,
) -> Result<Vec<String>, String> {
    with_project(selection, root_path, move |dir| rollback(dir, &backup_id)).await
}

fn validate_project_zip(name: &str, data: &[u8]) -> Result<(), String> {
    if !name.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
        || name.is_empty()
        || name.len() > 64
        || !data.starts_with(b"PK\x03\x04")
        || data.len() > PROJECT_ZIP_LIMIT
    {
        return Err("Invalid project ZIP".into());
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn save_project_zip(
    app: AppHandle,
    name: String,
    data: Vec<u8>,
) -> Result<Option<String>, String> {
    validate_project_zip(&name, &data)?;
    save_binary_file(app, format!("{name}.zip"), data, "ZIP", "zip").await
}

fn binary_stem<'a>(default_name: &'a str, extension: &str, label: &str) -> Result<&'a str, String> {
    let stem = match default_name.rsplit_once('.') {
        Some((stem, ext)) if ext.eq_ignore_ascii_case(extension) => stem,
        _ => default_name,
    };
    if stem.is_empty()
        || stem.len() > 64
        || !stem
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
    {
        return Err(format!("{label} ファイル名が無効です。"));
    }
    Ok(stem)
}

fn validate_unity_package(default_name: &str, data: &[u8]) -> Result<String, String> {
    let stem = binary_stem(default_name, "unitypackage", "Unity Package")?;
    if !(18..=PROJECT_ZIP_LIMIT).contains(&data.len()) || !data.starts_with(b"\x1f\x8b") {
        return Err("Unity Package のサイズまたはヘッダーが無効です。".into());
    }
    Ok(format!("{stem}.unitypackage"))
}

#[tauri::command]
pub(crate) async fn save_unity_package(
    app: AppHandle,
    default_name: String,
    data: Vec<u8>,
) -> Result<Option<String>, String> {
    let file_name = validate_unity_package(&default_name, &data)?;
    save_binary_file(app, file_name, data, "Unity Package", "unitypackage").await
}

fn validate_glb(default_name: &str, data: &[u8]) -> Result<String, String> {
    let stem = binary_stem(default_name, "glb", "GLB")?;
    if !(12..=PROJECT_ZIP_LIMIT).contains(&data.len())
        || &data[..4] != b"glTF"
        || u32::from_le_bytes(data[4..8].try_into().unwrap()) != 2
        || u32::from_le_bytes(data[8..12].try_into().unwrap()) as usize != data.len()
    {
        return Err("GLB ファイルのサイズまたはヘッダーが無効です。".into());
    }
    Ok(format!("{stem}.glb"))
}

#[tauri::command]
pub(crate) async fn save_glb_file(
    app: AppHandle,
    default_name: String,
    data: Vec<u8>,
) -> Result<Option<String>, String> {
    let file_name = validate_glb(&default_name, &data)?;
    save_binary_file(app, file_name, data, "glTF Binary", "glb").await
}

async fn save_binary_file(
    app: AppHandle,
    file_name: String,
    data: Vec<u8>,
    filter: &'static str,
    extension: &'static str,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(file) = app
            .dialog()
            .file()
            .set_file_name(file_name)
            .add_filter(filter, &[extension])
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let mut path = file.into_path().map_err(|e| e.to_string())?;
        if path.extension().is_none() {
            path.set_extension(extension);
        }
        if !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case(extension))
        {
            return Err(format!("拡張子に .{extension} を指定してください。"));
        }
        crate::storage::write_atomically(&path, &data).map_err(|e| e.to_string())?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    fn asset(path: &str, bytes: &[u8]) -> DeployAssetFile {
        DeployAssetFile {
            relative_path: path.into(),
            bytes: bytes.to_vec(),
        }
    }

    fn unity_fixture() -> (tempfile::TempDir, Directory) {
        let root = tempfile::tempdir().unwrap();
        fs::create_dir(root.path().join("Assets")).unwrap();
        fs::create_dir(root.path().join("ProjectSettings")).unwrap();
        let dir = Directory::open_tree(root.path()).unwrap();
        (root, dir)
    }

    #[test]
    fn unity_rejects_invalid_roots_paths_and_limits() {
        let (root, dir) = unity_fixture();
        let valid = "Assets/VRForge/A.png";
        for path in [
            "Assets/A.png",
            "Assets/VRForgeX/A.png",
            "Assets/VRForge/A.exe",
            "Assets/VRForge/../A.png",
            "Assets/VRForge/a\\A.png",
            "Assets/VRForge/a//A.png",
            "Assets/VRForge/COM1.png",
            "Assets/VRForge/a\n.png",
            "Assets/VRForge/a.PNG",
        ] {
            assert!(
                unity_changes(&dir, vec![asset(valid, b""), asset(path, b"")]).is_err(),
                "{path}"
            );
        }
        assert!(unity_changes(&dir, vec![]).is_err());
        assert!(unity_changes(
            &dir,
            (0..65)
                .map(|i| asset(&format!("Assets/VRForge/{i}.txt"), b""))
                .collect()
        )
        .is_err());
        assert!(unity_changes(
            &dir,
            vec![DeployAssetFile {
                relative_path: valid.into(),
                bytes: vec![0; UNITY_LIMIT as usize + 1]
            }]
        )
        .is_err());
        fs::remove_dir(root.path().join("ProjectSettings")).unwrap();
        assert!(unity_changes(&dir, vec![asset(valid, b"")]).is_err());
        assert!(!root.path().join(BACKUPS).exists());
    }

    #[cfg(unix)]
    #[test]
    fn unity_rejects_linked_directories_and_targets() {
        use std::os::unix::fs::symlink;
        let (root, dir) = unity_fixture();
        let outside = tempfile::tempdir().unwrap();
        let path = "Assets/VRForge/A.png";
        for name in ["Assets", "ProjectSettings", "Assets/VRForge", path] {
            let target = root.path().join(name);
            if target.exists() {
                fs::remove_dir(&target).unwrap();
            }
            symlink(outside.path(), &target).unwrap();
            assert!(unity_changes(&dir, vec![asset(path, b"")]).is_err());
            fs::remove_file(&target).unwrap();
            fs::create_dir(target).unwrap();
        }
    }

    #[test]
    fn unity_reverses_prior_writes_when_a_later_target_changes() {
        let (root, dir) = unity_fixture();
        let first = "Assets/VRForge/A.png";
        let last = "Assets/VRForge/B.txt";
        fixture(root.path(), first, "original");
        let changes =
            unity_changes(&dir, vec![asset(first, &[0, 255]), asset(last, b"new")]).unwrap();
        let expected = digest(change_manifest(&changes).unwrap());
        // Simulate a concurrent write after the plan was revalidated.
        fixture(root.path(), last, "concurrent");
        assert!(deploy_unity(&dir, changes, &expected).is_err());
        assert_eq!(fs::read(root.path().join(first)).unwrap(), b"original");
        assert_eq!(fs::read(root.path().join(last)).unwrap(), b"concurrent");
    }

    #[test]
    fn unity_preview_and_binary_roundtrip() {
        let (root, dir) = unity_fixture();
        let png = "Assets/VRForge/A.png";
        let glb = "Assets/VRForge/props/B.glb";
        let script = "Assets/VRForge/Editor/C.cs";
        let same = "Assets/VRForge/C.txt";
        fixture(root.path(), same, "same");
        fs::write(root.path().join(png), [255, 0, 128]).unwrap();
        let changes = unity_changes(
            &dir,
            vec![
                asset(png, &[137, 0]),
                asset(glb, b"glTF\0\xff"),
                asset(script, "日本語".as_bytes()),
                asset(same, b"same"),
            ],
        )
        .unwrap();
        let plan = unity_plan(&changes);
        assert_eq!(
            plan.iter().map(|v| v.status.as_str()).collect::<Vec<_>>(),
            ["overwrite", "create", "create", "unchanged"]
        );
        assert_eq!((plan[0].existing_bytes, plan[0].next_bytes), (Some(3), 2));
        assert!(!root.path().join(glb).exists());
        assert!(!root.path().join(BACKUPS).exists());
        let expected = digest(change_manifest(&changes).unwrap());
        let result = deploy_unity(&dir, changes, &expected).unwrap();
        assert_eq!(result.created_files, [glb, script]);
        assert_eq!(result.applied_files, [png, glb, script]);
        assert_eq!(fs::read(root.path().join(glb)).unwrap(), b"glTF\0\xff");
        assert_eq!(
            fs::read_to_string(root.path().join(script)).unwrap(),
            "日本語"
        );
        let id = &result.backup_id;
        let backup = root.path().join(BACKUPS).join(id);
        assert!(id.starts_with(UNITY_PREFIX));
        assert!(rollback(&dir, id).is_err());
        assert!(rollback_unity(&dir, "../bad").is_err());
        fs::write(backup.join("original/0"), [0]).unwrap();
        assert!(rollback_unity(&dir, id).is_err());
        fs::write(backup.join("original/0"), [255, 0, 128]).unwrap();
        assert_eq!(rollback_unity(&dir, id).unwrap(), [png, glb, script]);
        assert!(backup.join(".rolled-back").exists());
        assert_eq!(fs::read(root.path().join(png)).unwrap(), [255, 0, 128]);
        assert!(!root.path().join(glb).exists());
        assert!(!root.path().join(script).exists());
        assert!(rollback_unity(&dir, id).unwrap().is_empty());
    }

    #[test]
    fn unity_refuses_stale_preview_and_modified_rollback_before_writing() {
        let (root, dir) = unity_fixture();
        let first = "Assets/VRForge/a.txt";
        let last = "Assets/VRForge/b.txt";
        let prepare =
            || unity_changes(&dir, vec![asset(first, b"new"), asset(last, b"new")]).unwrap();
        let stale = digest(change_manifest(&prepare()).unwrap());
        fixture(root.path(), last, "old");
        assert!(deploy_unity(&dir, prepare(), &stale).is_err());
        assert!(!root.path().join(first).exists());
        let id = deploy_unity(
            &dir,
            prepare(),
            &digest(change_manifest(&prepare()).unwrap()),
        )
        .unwrap()
        .backup_id;
        fixture(root.path(), last, "edited-by-user");
        assert!(rollback_unity(&dir, &id)
            .unwrap_err()
            .to_string()
            .contains("変更"));
        assert_eq!(fs::read(root.path().join(first)).unwrap(), b"new");
        fixture(root.path(), last, "new");
        fixture(&root.path().join(BACKUPS).join(&id), "manifest.json", "[]");
        assert!(rollback_unity(&dir, &id).is_err());
        assert!(root.path().join(first).exists());
    }

    fn deploy_fixture(dir: &Directory, files: Vec<DeployAssetFile>) -> String {
        let changes = unity_changes(dir, files).unwrap();
        let expected = digest(change_manifest(&changes).unwrap());
        deploy_unity(dir, changes, &expected).unwrap().backup_id
    }

    #[test]
    fn recovered_unity_deploy_does_not_shadow_earlier_backup() {
        let (root, dir) = unity_fixture();
        let a = "Assets/VRForge/A.png";
        let b = "Assets/VRForge/B.png";
        let first = deploy_fixture(&dir, vec![asset(a, b"a")]);
        let changes = unity_changes(&dir, vec![asset(a, b"b"), asset(b, b"new")]).unwrap();
        let expected = digest(change_manifest(&changes).unwrap());
        fixture(root.path(), b, "concurrent");
        assert!(deploy_unity(&dir, changes, &expected).is_err());
        assert_eq!(list_unity_backups(&dir).unwrap(), vec![first]);
    }

    #[test]
    fn unity_rollback_skips_already_deleted_assets() {
        let (root, dir) = unity_fixture();
        let a = "Assets/VRForge/A.png";
        let b = "Assets/VRForge/B.png";
        let id = deploy_fixture(&dir, vec![asset(a, b"a"), asset(b, b"b")]);
        fs::remove_file(root.path().join(a)).unwrap();
        assert_eq!(rollback_unity(&dir, &id).unwrap(), [b]);
        assert!(!root.path().join(b).exists());
    }

    #[test]
    fn unity_rollback_accepts_reserialized_meta_only_with_same_guid() {
        let (root, dir) = unity_fixture();
        let png = "Assets/VRForge/A.png";
        let meta = "Assets/VRForge/A.png.meta";
        let yaml = "fileFormatVersion: 2\nguid: 0123456789abcdef0123456789abcdef\n";
        let id = deploy_fixture(&dir, vec![asset(png, b"png"), asset(meta, yaml.as_bytes())]);
        for edited in [
            yaml.replace("0123", "abcd").into_bytes(),
            b"fileFormatVersion: 2\n".to_vec(),
            [yaml.as_bytes(), b"\xff"].concat(),
            yaml.repeat(2).into_bytes(),
        ] {
            fs::write(root.path().join(meta), edited).unwrap();
            assert!(rollback_unity(&dir, &id).is_err());
            assert!(root.path().join(png).exists());
        }
        fixture(
            root.path(),
            meta,
            &format!("{yaml}TextureImporter:\n  serializedVersion: 13\n"),
        );
        assert_eq!(rollback_unity(&dir, &id).unwrap(), [png, meta]);
        assert!(!root.path().join(png).exists());
        assert!(!root.path().join(meta).exists());
    }

    #[test]
    fn lists_pending_unity_deploy_backups_newest_first_after_reopening() {
        let (root, dir) = unity_fixture();
        let path = "Assets/VRForge/A.png";
        let first = deploy_fixture(&dir, vec![asset(path, b"first")]);
        let second = deploy_fixture(&dir, vec![asset(path, b"second")]);
        let patch_id = apply(&dir, vec![patch("project.godot")], None)
            .unwrap()
            .backup_id;
        drop(dir);
        let dir = Directory::open_tree(root.path()).unwrap();
        assert_eq!(list_backups(&dir).unwrap(), [patch_id]);
        assert_eq!(
            list_unity_backups(&dir).unwrap(),
            [second.clone(), first.clone()]
        );
        rollback_unity(&dir, &second).unwrap();
        assert_eq!(list_unity_backups(&dir).unwrap(), [first]);
    }

    #[test]
    fn unity_package_bounds_and_suffix() {
        let mut data = vec![0; PROJECT_ZIP_LIMIT + 1];
        data[..2].copy_from_slice(b"\x1f\x8b");
        assert_eq!(
            validate_unity_package("A_1-b", &data[..18]).unwrap(),
            "A_1-b.unitypackage"
        );
        let stem = "a".repeat(64);
        assert_eq!(
            validate_unity_package(&format!("{stem}.UnityPackage"), &data[..PROJECT_ZIP_LIMIT])
                .unwrap(),
            format!("{stem}.unitypackage")
        );
        assert!(validate_unity_package("a", &data[..17]).is_err());
        assert!(validate_unity_package("a", &data).is_err());
        data[1] = 0;
        assert!(validate_unity_package("a", &data[..18]).is_err());
    }

    #[test]
    fn unity_package_rejects_invalid_names() {
        let mut data = [0; 18];
        data[..2].copy_from_slice(b"\x1f\x8b");
        for name in [
            "",
            ".unitypackage",
            "../Prop",
            r"a\b",
            "a b",
            "小物",
            "a.zip",
            "a.unitypackage.unitypackage",
            &"a".repeat(65),
        ] {
            assert!(validate_unity_package(name, &data).is_err(), "{name}");
        }
    }

    fn glb_bytes(len: usize) -> Vec<u8> {
        let mut data = vec![0; len];
        data[..4].copy_from_slice(b"glTF");
        data[4..8].copy_from_slice(&2u32.to_le_bytes());
        data[8..12].copy_from_slice(&(len as u32).to_le_bytes());
        data
    }

    #[test]
    fn glb_accepts_size_limits_and_normalizes_names() {
        assert_eq!(
            validate_glb("Prop_1-A", &glb_bytes(12)).unwrap(),
            "Prop_1-A.glb"
        );
        let stem = "x".repeat(64);
        assert_eq!(
            validate_glb(&format!("{stem}.GlB"), &glb_bytes(PROJECT_ZIP_LIMIT)).unwrap(),
            format!("{stem}.glb")
        );
        assert!(validate_glb("Prop", &glb_bytes(PROJECT_ZIP_LIMIT + 1)).is_err());
    }

    #[test]
    fn glb_rejects_invalid_headers() {
        let mut data = glb_bytes(24);
        assert!(validate_glb("Prop", &data[..11]).is_err());
        assert!(validate_glb("Prop", &data[..23]).is_err());
        data[4] = 1;
        assert!(validate_glb("Prop", &data).is_err());
        data[4] = 2;
        data[0] = 0;
        assert!(validate_glb("Prop", &data).is_err());
    }

    #[test]
    fn glb_rejects_unsafe_default_names() {
        let data = glb_bytes(12);
        for name in [
            "",
            ".glb",
            "../prop.glb",
            r"..\prop",
            "a.glb.glb",
            "a b",
            "小物",
            &"a".repeat(65),
        ] {
            assert!(validate_glb(name, &data).is_err(), "{name}");
        }
    }

    #[test]
    fn project_zip_accepts_payloads_over_two_mib_up_to_sixteen_mib() {
        let mut data = b"PK\x03\x04".to_vec();
        data.resize(2 * 1024 * 1024 + 1, 0);
        assert!(validate_project_zip("ConcretePanel", &data).is_ok());
        data.resize(16 * 1024 * 1024, 0);
        assert!(validate_project_zip("ConcretePanel", &data).is_ok());
        data.push(0);
        assert!(validate_project_zip("ConcretePanel", &data).is_err());
    }

    #[test]
    fn scans_godot_and_android_xr() {
        let root = tempfile::tempdir().unwrap();
        fixture(root.path(),"project.godot","[xr]\nopenxr/enabled=true\nshaders/enabled=false\n[rendering]\nrenderer/rendering_method=\"mobile\"");
        fixture(
            root.path(),
            "Assets/Plugins/Android/AndroidManifest.xml",
            r#"<manifest xmlns:android="http://schemas.android.com/apk/res/android">
            <!-- <uses-feature android:name="oculus.fake"/> -->
            <uses-feature android:name="android.hardware.vr.headtracking"/>
            <uses-feature android:required="false" android:name="oculus.software.handtracking"/>
            <uses-permission android:name="com.oculus.permission.HAND_TRACKING"/>
        </manifest>"#,
        );
        let report = scan(root.path(), SCAN_LIMIT, SCAN_TIME, |_| true).unwrap();
        assert_eq!(report.engines, ["Unity", "Godot"]);
        assert_eq!(report.godot_settings["xr/openxr/enabled"], "true");
        assert_eq!(report.godot_settings["xr/shaders/enabled"], "false");
        assert_eq!(
            report.godot_settings["rendering/renderer/rendering_method"],
            "mobile"
        );
        assert_eq!(report.unity_settings.len(), 3);
        assert_eq!(
            report.unity_settings["android.hardware.vr.headtracking"],
            "true"
        );
        assert_eq!(
            report.unity_settings["oculus.software.handtracking"],
            "false"
        );
        assert_eq!(
            report.unity_settings["com.oculus.permission.HAND_TRACKING"],
            "true"
        );
    }

    fn patch(name: &str) -> ExportFile {
        ExportFile {
            relative_path: name.into(),
            content: "changed".into(),
        }
    }

    #[test]
    fn reads_only_supported_patch_targets() {
        let root = tempfile::tempdir().unwrap();
        let dir = Directory::open_tree(root.path()).unwrap();
        for name in [
            "Config/DefaultEngine.ini",
            "project.godot",
            "Assets/Plugins/Android/AndroidManifest.xml",
        ] {
            assert_eq!(dir.read_patch_text(name).unwrap(), None);
            fixture(root.path(), name, name);
            assert_eq!(dir.read_patch_text(name).unwrap().as_deref(), Some(name));
        }
        fixture(root.path(), "Packages/manifest.json", "{}");
        for name in [
            "Packages/manifest.json",
            "./project.godot",
            "../project.godot",
        ] {
            let error = dir.read_patch_text(name).unwrap_err();
            assert_eq!(error.to_string(), "Unsupported patch target");
        }
    }

    #[test]
    fn restores_original_bytes_and_removes_created_files() {
        let root = tempfile::tempdir().unwrap();
        let dir = Directory::open_tree(root.path()).unwrap();
        let old = "\u{feff}[xr]\r\n; 既存";
        fixture(root.path(), "project.godot", old);
        assert!(apply(&dir, vec![patch("project.godot")], Some(vec![None])).is_err());
        let result = apply(
            &dir,
            vec![patch("project.godot"), patch("Config/DefaultEngine.ini")],
            None,
        )
        .unwrap();
        assert_eq!(result.created_files, ["Config/DefaultEngine.ini"]);
        assert_eq!(
            dir.text(Path::new("project.godot")).unwrap().unwrap(),
            "changed"
        );
        assert_eq!(
            scan(root.path(), SCAN_LIMIT, SCAN_TIME, |_| true)
                .unwrap()
                .files_scanned,
            2
        );
        fixture(root.path(), "Config/DefaultEngine.ini", "edited");
        assert!(rollback(&dir, &result.backup_id).is_err());
        assert_eq!(
            dir.text(Path::new("project.godot")).unwrap().unwrap(),
            "changed"
        );
        fixture(root.path(), "Config/DefaultEngine.ini", "changed");
        assert_eq!(
            rollback(&dir, &result.backup_id).unwrap(),
            result.applied_files
        );
        assert_eq!(
            fs::read(root.path().join("project.godot")).unwrap(),
            old.as_bytes()
        );
        assert!(!root.path().join("Config/DefaultEngine.ini").exists());
    }

    #[test]
    fn rollback_skips_already_restored_files() {
        let root = tempfile::tempdir().unwrap();
        let dir = Directory::open_tree(root.path()).unwrap();
        let a = "project.godot";
        let b = "Config/DefaultEngine.ini";
        fixture(root.path(), a, "original a");
        fixture(root.path(), b, "original b");
        let result = apply(&dir, vec![patch(a), patch(b)], None).unwrap();
        fixture(root.path(), b, "original b");
        assert_eq!(rollback(&dir, &result.backup_id).unwrap(), [a]);
        assert_eq!(
            fs::read_to_string(root.path().join(a)).unwrap(),
            "original a"
        );
        assert_eq!(
            fs::read_to_string(root.path().join(b)).unwrap(),
            "original b"
        );
    }

    #[test]
    fn rollback_skips_missing_created_files() {
        let root = tempfile::tempdir().unwrap();
        let dir = Directory::open_tree(root.path()).unwrap();
        let a = "project.godot";
        let b = "Config/DefaultEngine.ini";
        fixture(root.path(), a, "original");
        let result = apply(&dir, vec![patch(a), patch(b)], None).unwrap();
        fs::remove_file(root.path().join(b)).unwrap();
        assert_eq!(rollback(&dir, &result.backup_id).unwrap(), [a]);
        assert_eq!(fs::read_to_string(root.path().join(a)).unwrap(), "original");
        assert!(!root.path().join(b).exists());
    }

    #[test]
    fn lists_pending_backups_after_reopening_and_rolls_back_newest_first() {
        let root = tempfile::tempdir().unwrap();
        let path = "project.godot";
        fixture(root.path(), path, "original");
        let dir = Directory::open_tree(root.path()).unwrap();
        assert!(list_backups(&dir).unwrap().is_empty());
        let first = apply(&dir, vec![patch(path)], None).unwrap().backup_id;
        let second = apply(
            &dir,
            vec![ExportFile {
                relative_path: path.into(),
                content: "latest".into(),
            }],
            None,
        )
        .unwrap()
        .backup_id;
        let incomplete = format!("{}-{}", u128::MAX, digest(""));
        fs::create_dir(root.path().join(BACKUPS).join(incomplete)).unwrap();
        drop(dir);

        let dir = Directory::open_tree(root.path()).unwrap();
        assert_eq!(list_backups(&dir).unwrap(), [second.clone(), first.clone()]);
        assert_eq!(rollback(&dir, &second).unwrap(), [path]);
        assert_eq!(
            fs::read_to_string(root.path().join(path)).unwrap(),
            "changed"
        );
        drop(dir);

        let dir = Directory::open_tree(root.path()).unwrap();
        assert_eq!(list_backups(&dir).unwrap(), [first.clone()]);
        assert_eq!(rollback(&dir, &first).unwrap(), [path]);
        assert_eq!(
            fs::read_to_string(root.path().join(path)).unwrap(),
            "original"
        );
        assert!(list_backups(&dir).unwrap().is_empty());
        assert!(rollback(&dir, &second).unwrap().is_empty());
    }

    #[test]
    fn rejects_modified_backup_before_restoring_any_file() {
        let root = tempfile::tempdir().unwrap();
        let dir = Directory::open_tree(root.path()).unwrap();
        let new = "Config/DefaultEngine.ini";
        let existing = "project.godot";
        fixture(root.path(), existing, "original");
        let result = apply(&dir, vec![patch(new), patch(existing)], None).unwrap();
        let backup = root.path().join(BACKUPS).join(&result.backup_id);
        fixture(&backup, "original/1", "corrupt");
        assert!(rollback(&dir, &result.backup_id).is_err());
        fixture(&backup, "original/1", "original");
        fixture(&backup, "manifest.json", "[]");
        assert!(rollback(&dir, &result.backup_id).is_err());
        assert_eq!(
            fs::read_to_string(root.path().join(new)).unwrap(),
            "changed"
        );
        assert_eq!(
            fs::read_to_string(root.path().join(existing)).unwrap(),
            "changed"
        );
    }

    #[test]
    fn rejects_unsafe_patches_before_writing() {
        let root = tempfile::tempdir().unwrap();
        let dir = Directory::open_tree(root.path()).unwrap();
        let hook = ".git/hooks/pre-commit";
        fixture(root.path(), hook, "original hook");
        for name in [
            "../escape",
            "dir\\..\\file",
            "/tmp/test",
            ".VR-FORGE-BACKUPS/data",
            "C:\\outside",
            hook,
            "Config/unrelated.ini",
        ] {
            assert!(apply(&dir, vec![patch("project.godot"), patch(name)], None).is_err());
            assert!(rollback(&dir, name).is_err());
        }
        assert!(!root.path().join("project.godot").exists());
        assert!(!root.path().join(BACKUPS).exists());
        assert_eq!(
            fs::read_to_string(root.path().join(hook)).unwrap(),
            "original hook"
        );
        fixture(root.path(), "large", &"a".repeat(CONFIG_LIMIT as usize + 1));
        assert!(dir.text(Path::new("large")).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn rejects_rollback_after_target_becomes_a_link() {
        let root = tempfile::tempdir().unwrap();
        let dir = Directory::open_tree(root.path()).unwrap();
        let result = apply(&dir, vec![patch("project.godot")], None).unwrap();
        let target = root.path().join("project.godot");
        fs::remove_file(&target).unwrap();
        fixture(root.path(), "other", "changed");
        std::os::unix::fs::symlink("other", &target).unwrap();
        assert!(rollback(&dir, &result.backup_id).is_err());
        assert!(target.is_symlink());
    }

    #[cfg(unix)]
    #[test]
    fn rejects_patch_and_backup_links() {
        use std::os::unix::fs::symlink;
        let root = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let dir = Directory::open_tree(root.path()).unwrap();
        fixture(outside.path(), "DefaultEngine.ini", "safe");
        symlink(outside.path(), root.path().join("Config")).unwrap();
        let target = root.path().join("project.godot");
        symlink(outside.path().join("DefaultEngine.ini"), &target).unwrap();
        for name in ["Config/DefaultEngine.ini", "project.godot"] {
            assert!(dir.text(Path::new(name)).is_err());
            assert!(apply(&dir, vec![patch(name)], None).is_err());
        }
        fs::remove_file(&target).unwrap();
        symlink(outside.path(), root.path().join(BACKUPS)).unwrap();
        assert!(apply(&dir, vec![patch("project.godot")], None).is_err());
        assert!(!target.exists());
        assert_eq!(
            fs::read_to_string(outside.path().join("DefaultEngine.ini")).unwrap(),
            "safe"
        );
    }

    #[test]
    #[cfg(target_os = "linux")] // Uses sparse files for the size thresholds.
    fn quest_prioritizes_flagged_assets_before_capping_lists() {
        let (tmp, dir) = unity_fixture();
        for i in 0..101 {
            fixture(tmp.path(), &format!("Assets/{i}.png"), "image");
            fixture(tmp.path(), &format!("Assets/{i}.mat"), "m_Name: Material");
            for ext in ["ogg", "blend"] {
                fs::File::create(tmp.path().join(format!("Assets/{i}.{ext}")))
                    .unwrap()
                    .set_len((15 << 20) + i)
                    .unwrap();
            }
        }
        fixture(tmp.path(), "Assets/small.png", "");
        fixture(tmp.path(), "Assets/small.png.meta", "maxTextureSize: 4096");
        let scan = quest_scan(&dir, SCAN_LIMIT, SCAN_TIME).unwrap();
        assert!(scan.truncated);
        assert_eq!(scan.materials.len(), 100);
        assert_eq!(scan.textures.len(), 100);
        assert_eq!(scan.textures[99].file.relative_path, "Assets/small.png");
        for files in [&scan.audio, &scan.meshes] {
            assert_eq!(files.len(), 50);
            assert_eq!(files[0].bytes, (15 << 20) + 100);
            assert_eq!(files[49].bytes, (15 << 20) + 51);
        }
    }

    #[test]
    fn quest_resolves_package_and_builtin_shaders_and_bounds_large_headers() {
        let (tmp, dir) = unity_fixture();
        let root = tmp.path();
        for (name, id, guid) in [
            ("builtin", 10703, BUILTIN_SHADER_GUID),
            ("package", 4800000, "11111111111111111111111111111111"),
            ("large", 4800000, "22222222222222222222222222222222"),
            ("unknown", 4800000, "33333333333333333333333333333333"),
            ("late", 4800000, "44444444444444444444444444444444"),
        ] {
            fixture(
                root,
                &format!("Assets/{name}.mat"),
                &format!("m_Name: {name}\nm_Shader: {{fileID: {id}, guid: {guid}}}"),
            );
        }
        fixture(
            root,
            "Packages/com.vrchat.base/Toon.shader",
            r#"Shader "VRChat/Mobile/Toon Lit" {"#,
        );
        fixture(
            root,
            "Packages/com.vrchat.base/Toon.shader.meta",
            "guid: 11111111111111111111111111111111",
        );
        fixture(root, "Packages/com.vrchat.base/ignored.mat", "");
        fixture(
            root,
            "Assets/Large.shader",
            &format!("Shader \"Poiyomi\" {{\n{}", " ".repeat(300 * 1024)),
        );
        fixture(
            root,
            "Assets/Large.shader.meta",
            "guid: 22222222222222222222222222222222",
        );
        fixture(
            root,
            "Assets/Late.shader",
            &format!("{}Shader \"Late\"", " ".repeat(8192)),
        );
        fixture(
            root,
            "Assets/Late.shader.meta",
            "guid: 44444444444444444444444444444444",
        );
        let scan = quest_scan(&dir, SCAN_LIMIT, SCAN_TIME).unwrap();
        assert!(!scan.truncated);
        assert_eq!(scan.materials.len(), 5);
        let material = |name: &str| scan.materials.iter().find(|m| m.name == name).unwrap();
        for (name, shader) in [
            ("builtin", "Mobile/Diffuse"),
            ("package", "VRChat/Mobile/Toon Lit"),
        ] {
            let m = material(name);
            assert_eq!(m.shader_name, shader);
            assert!(!m.incompatible && !m.unverified);
        }
        assert_eq!(material("large").shader_name, "Poiyomi");
        assert!(material("large").incompatible);
        for name in ["unknown", "late"] {
            let m = material(name);
            assert!(m.unverified && !m.incompatible);
        }
    }

    #[test]
    fn quest_classifies_builtin_shaders_by_serialized_file_id() {
        let (tmp, dir) = unity_fixture();
        let cases = [
            (7, "Legacy Shaders/Diffuse", true),
            (45, "Standard (Specular setup)", true),
            (46, "Standard", true),
            (211, "Particles/Standard Unlit", true),
            (10701, "Mobile/VertexLit", false),
            (10704, "Mobile/Bumped Diffuse", false),
            (10705, "Mobile/Bumped Specular", false),
            (10708, "Mobile/Unlit (Supports Lightmap)", false),
            (10750, "Unlit/Transparent", false),
            (10751, "Unlit/Transparent Cutout", false),
            (10752, "Unlit/Texture", false),
            (10753, "Sprites/Default", false),
            (10755, "Unlit/Color", false),
            (10770, "UI/Default", false),
            (999999, "", false),
        ];
        for (id, _, _) in cases {
            fixture(
                tmp.path(),
                &format!("Assets/{id}.mat"),
                &format!("m_Name: {id}\nm_Shader: {{fileID: {id}, guid: {BUILTIN_SHADER_GUID}, type: 0}}"),
            );
        }

        let scan = quest_scan(&dir, SCAN_LIMIT, SCAN_TIME).unwrap();
        assert_eq!(scan.materials.len(), cases.len());
        for (id, shader, incompatible) in cases {
            let name = id.to_string();
            let material = scan.materials.iter().find(|m| m.name == name).unwrap();
            assert_eq!(material.shader_name, shader, "fileID {id}");
            assert_eq!(material.incompatible, incompatible, "fileID {id}");
            assert_eq!(material.unverified, shader.is_empty(), "fileID {id}");
        }
    }

    #[test]
    fn quest_resolves_materials_and_reads_import_settings() {
        let (tmp, dir) = unity_fixture();
        let root = tmp.path();
        for (i, shader) in ["lilToon", "VRChat/Mobile/Toon Lit"].iter().enumerate() {
            let guid = format!("{:032x}", i + 1);
            fixture(
                root,
                &format!("Assets/{i}.mat"),
                &format!(
                    "  m_Name: Body{i}\n  m_Shader: {{fileID: 4800000, guid: {guid}, type: 3}}"
                ),
            );
            fixture(
                root,
                &format!("Assets/Shaders/{i}.shader"),
                &format!("// comment\n  Shader \"{shader}\" {{"),
            );
            fixture(
                root,
                &format!("Assets/Shaders/{i}.shader.meta"),
                &format!("guid: {guid}\n"),
            );
        }
        fixture(
            root,
            "Assets/S.mat",
            "m_Shader: {fileID: 46, guid: 0000000000000000f000000000000000, type: 0}",
        );
        fixture(root, "Assets/P.mat", "- _PoiyomiVersion: 1");
        fixture(root, "Assets/L.mat", "- _MainTexHSVG: 1");
        fixture(root,"Assets/肌.PNG.meta","  enableMipMap: 0\n  maxTextureSize: 2048\n  - buildTarget: DefaultTexturePlatform\n    maxTextureSize: 4096\n    textureCompression: 0\n  - buildTarget: Android\n    overridden: 1\n    maxTextureSize: 2048\n  - buildTarget: Standalone\n    maxTextureSize: 512\n    overridden: 0");
        for (name, mib) in [
            ("肌.PNG", 8),
            ("voice.wav", 1),
            ("small.ogg", 1),
            ("music.mp3", 2),
            ("big.fbx", 15),
            ("small.obj", 14),
        ] {
            fs::File::create(root.join("Assets").join(name))
                .unwrap()
                .set_len(mib << 20)
                .unwrap();
        }
        let scan = quest_scan(&dir, SCAN_LIMIT, SCAN_TIME).unwrap();
        assert!(!scan.truncated);
        assert_eq!(scan.materials.len(), 5);
        for shader in ["Standard", "lilToon", "Poiyomi (推定)", "lilToon (推定)"] {
            assert!(scan
                .materials
                .iter()
                .any(|m| m.incompatible && m.shader_name == shader));
        }
        let mobile = &scan.materials[4];
        assert!(!mobile.incompatible);
        assert_eq!(mobile.name, "Body1");
        assert_eq!(mobile.shader_name, "VRChat/Mobile/Toon Lit");
        let t = &scan.textures[0];
        assert_eq!(t.file.relative_path, "Assets/肌.PNG");
        assert_eq!(t.file.bytes, 8 << 20);
        assert_eq!(t.max_texture_size, 4096);
        assert_eq!(t.texture_compression, Some(0));
        assert_eq!(t.mipmap_enabled, Some(false));
        assert!(t.android_overridden);
        assert_eq!(t.android_max_texture_size, Some(2048));
        assert_eq!(scan.audio.len(), 2);
        assert_eq!(scan.audio[0].relative_path, "Assets/music.mp3");
        assert_eq!(scan.meshes.len(), 1);
        assert_eq!(scan.meshes[0].bytes, 15 << 20);
    }

    #[test]
    fn quest_validates_roots_and_bounds() {
        let (tmp, dir) = unity_fixture();
        assert!(quest_scan(
            &dir.child("Assets".as_ref(), false).unwrap(),
            SCAN_LIMIT,
            SCAN_TIME
        )
        .is_err());
        fixture(tmp.path(), "Assets/a.mat", &"x".repeat(256 * 1024 + 1));
        assert!(
            quest_scan(&dir, SCAN_LIMIT, Duration::ZERO)
                .unwrap()
                .truncated
        );
        assert_eq!(quest_scan(&dir, 1, SCAN_TIME).unwrap().entries_scanned, 1);
        assert!(quest_scan(&dir, SCAN_LIMIT, SCAN_TIME).unwrap().truncated);
        for i in 0..101 {
            fixture(tmp.path(), &format!("Assets/{i}.jpg"), &"x".repeat(i));
        }
        let scan = quest_scan(&dir, SCAN_LIMIT, SCAN_TIME).unwrap();
        assert_eq!(scan.textures.len(), 100);
        assert_eq!(scan.textures[0].file.bytes, 100);
        assert_eq!(scan.textures[99].file.bytes, 1);
    }

    #[cfg(unix)]
    #[test]
    fn quest_skips_links_including_companions() {
        use std::os::unix::fs::symlink;
        let (tmp, dir) = unity_fixture();
        let outside = tempfile::tempdir().unwrap();
        fixture(outside.path(), "secret.mat", "maxTextureSize: 8192");
        fixture(tmp.path(), "Assets/a.png", "");
        let assets = tmp.path().join("Assets");
        symlink(outside.path(), assets.join("linked")).unwrap();
        symlink(outside.path(), tmp.path().join("Packages")).unwrap();
        fixture(
            outside.path(),
            "oversized.shader.meta",
            &"x".repeat(300 * 1024),
        );
        fixture(outside.path(), "oversized.shader", "");
        for name in ["a.png.meta", "secret.mat"] {
            symlink(outside.path().join("secret.mat"), assets.join(name)).unwrap();
        }
        let scan = quest_scan(&dir, SCAN_LIMIT, SCAN_TIME).unwrap();
        assert!(!scan.truncated);
        assert!(scan.materials.is_empty());
        assert_eq!(scan.textures[0].max_texture_size, 0);
    }
    #[test]
    fn quest_decodes_animator_names() {
        for (scalar, expected) in [
            ("'[FX] Main'", "[FX] Main"),
            ("'Avatar''s FX'", "Avatar's FX"),
            (r#"""FX"""#, r#""FX""#),
            (r#""\u30A2\u30D0""#, "アバ"),
            (r#""\x41\uD83D\uDE00\U0001F600""#, "A😀😀"),
            (r#""\"\\\n\t\r""#, "\"\\\n\t\r"),
            (r#""\uD800\u0041""#, "Avatar"),
            (r#""\uDC00""#, "Avatar"),
            (r#""\U00110000""#, "Avatar"),
            (r#""\xF""#, "Avatar"),
            (r#""FX\q""#, "Avatar"),
            ("\"\\u30A2\\u30D0\\\n    \\u30BF\"", "Avatar"),
            ("'Main\n    FX'", "Avatar"),
            ("'Avatar ''FX''\n    Main'", "Avatar"),
            ("\"", "Avatar"),
            ("'", "Avatar"),
        ] {
            let text = format!("--- !u!91 &1\nAnimatorController:\n  m_Name: {scalar}\n");
            let animator =
                quest_animator("Avatar.controller".into(), "Avatar".into(), &text, false);
            assert_eq!(animator.name, expected, "{scalar}");
        }
    }

    #[test]
    fn quest_ignores_layer_names_when_controller_name_is_empty() {
        for field in ["  m_Name:\n", "  m_Name: ''\n", ""] {
            let text = format!(
                "--- !u!91 &1\nAnimatorController:\n{field}  m_AnimatorLayers:\n  - serializedVersion: 5\n    m_Name: Base Layer\n"
            );
            let animator =
                quest_animator("Avatar.controller".into(), "Avatar".into(), &text, false);
            assert_eq!(animator.name, "Avatar");
            assert_eq!(animator.layer_count, 1);
        }
    }

    #[test]
    fn quest_parses_animator_controllers() {
        let (tmp, dir) = unity_fixture();
        fixture(
            tmp.path(),
            "Assets/Controllers/Avatar.controller",
            r#"%YAML 1.1
%TAG !u! tag:unity3d.com,2011:
--- !u!91 &9100000
AnimatorController:
  m_ObjectHideFlags: 0
  m_Name: AvatarController
  m_AnimatorParameters:
  - m_Name: GestureLeft
    m_Type: 3
  - m_Name: IsMoving
    m_Type: 4
  m_AnimatorLayers:
  - serializedVersion: 5
    m_Name: Base Layer
  - serializedVersion: 5
    m_Name: Gesture Layer
--- !u!1102 &1
AnimatorState:
  m_Name: Idle
  m_WriteDefaultValues: 1
--- !u!1102 &2
AnimatorState:
  m_Name: Wave
  m_WriteDefaultValues: 0
--- !u!1107 &3
AnimatorStateMachine:
  m_Name: Base Layer
  m_AnyStateTransitions:
  - {fileID: 111}
  - fileID: 222
"#,
        );
        fixture(
            tmp.path(),
            "Assets/Empty.controller",
            r#"--- !u!91 &1
AnimatorController:
  m_AnimatorParameters: []
  m_AnimatorLayers: []
"#,
        );
        let scan = quest_scan(&dir, SCAN_LIMIT, SCAN_TIME).unwrap();
        let avatar = scan
            .animators
            .iter()
            .find(|a| a.name == "AvatarController")
            .unwrap();
        assert_eq!(avatar.relative_path, "Assets/Controllers/Avatar.controller");
        assert_eq!(avatar.layer_count, 2);
        assert_eq!(avatar.state_count, 2);
        assert_eq!(avatar.parameter_count, 2);
        assert_eq!(avatar.write_defaults_on, 1);
        assert_eq!(avatar.write_defaults_off, 1);
        assert_eq!(avatar.any_state_transition_count, 2);
        assert!(!avatar.partial);
        let empty = scan
            .animators
            .iter()
            .find(|a| a.relative_path == "Assets/Empty.controller")
            .unwrap();
        assert_eq!(empty.name, "Empty");
        assert_eq!(empty.layer_count, 0);
        assert_eq!(empty.state_count, 0);
        assert_eq!(empty.parameter_count, 0);
    }

    #[test]
    fn quest_parses_prefab_components() {
        let (tmp, dir) = unity_fixture();
        fixture(
            tmp.path(),
            "Assets/Avatar.prefab",
            r#"%YAML 1.1
--- !u!137 &100
SkinnedMeshRenderer:
  m_Name: Body
--- !u!23 &101
MeshRenderer:
  m_Name: Renderer
--- !u!108 &102
Light:
  m_Type: 1
--- !u!198 &103
ParticleSystem:
  m_Name: Particles
--- !u!114 &104
MonoBehaviour:
  m_Script: {fileID: 1}
  baseAnimationLayers:
  - m_Name: Base
--- !u!114 &105
MonoBehaviour:
  m_Script: {fileID: 2}
  lipSync: 1
  customExpressions: 1
--- !u!114 &106
MonoBehaviour:
  m_Script: {fileID: 3}
  pull: 0.2
  spring: 0.3
  stiffness: 0.4
--- !u!114 &107
MonoBehaviour:
  m_Script: {fileID: 4}
  m_Name: VRCPhysBone
"#,
        );
        let scan = quest_scan(&dir, SCAN_LIMIT, SCAN_TIME).unwrap();
        assert_eq!(scan.prefabs.len(), 1);
        let prefab = &scan.prefabs[0];
        assert_eq!(prefab.relative_path, "Assets/Avatar.prefab");
        assert_eq!(prefab.name, "Avatar");
        assert!(prefab.has_avatar_descriptor);
        assert_eq!(prefab.skinned_mesh_count, 1);
        assert_eq!(prefab.mesh_renderer_count, 1);
        assert_eq!(prefab.light_count, 1);
        assert_eq!(prefab.particle_system_count, 1);
        assert_eq!(prefab.phys_bone_count, 2);
        assert!(!prefab.partial);
    }

    #[test]
    fn quest_ignores_indented_component_names() {
        let prefab = quest_prefab(
            "Assets/Avatar.prefab".into(),
            "Avatar".into(),
            "--- !u!114 &1\nMonoBehaviour:\n  Light: {fileID: 0}",
            false,
        );
        assert_eq!(prefab.light_count, 0);
        assert!(is_unity_doc("--- !u!108", "!u!108", "Light:"));
        assert!(is_unity_doc("--- !u!0 &1\nLight:", "!u!108", "Light:"));
        assert!(!is_unity_doc("--- !u!1080 !u!108", "!u!108", "Light:"));
    }

    #[test]
    fn quest_requires_exact_phys_bone_class_or_fields() {
        for (fields, expected) in [
            ("  m_EditorClassIdentifier: VRCPhysBoneCollider", 0),
            ("  m_Name: SDK::VRCPhysBone_extra", 0),
            ("  m_Name: \"SDK.VRCPhysBone", 0),
            ("  m_EditorClassIdentifier: 'SDK::VRCPhysBone", 0),
            ("  description: VRCPhysBone", 0),
            ("  description: 'pull: 1 spring: 1 stiffness: 1'", 0),
            (
                "  settings:\n    pull: 1\n    spring: 1\n    stiffness: 1",
                0,
            ),
            ("  m_EditorClassIdentifier: SDK::VRCPhysBone", 1),
            ("  m_Name: \"SDK.VRCPhysBone\"", 1),
            ("  pull: 0.2\n  spring: 0.3\n  stiffness: 0.4", 1),
        ] {
            let prefab = quest_prefab(
                "Assets/Avatar.prefab".into(),
                "Avatar".into(),
                &format!("--- !u!114 &1\nMonoBehaviour:\n{fields}"),
                false,
            );
            assert_eq!(prefab.phys_bone_count, expected, "{fields}");
        }
    }

    #[test]
    fn quest_requires_avatar_descriptor_fields() {
        for (fields, expected) in [
            ("  description: \"baseAnimationLayers: []\"", false),
            ("  description: |\n    baseAnimationLayers: []", false),
            ("  settings:\n    baseAnimationLayers: []", false),
            ("  lipSync: 1\n  description: 'customExpressions: 1'", false),
            ("  lipSync: 1\n  ViewPosition: {x: 0, y: 1, z: 0}", true),
            ("  baseAnimationLayers: []", true),
        ] {
            let prefab = quest_prefab(
                "Assets/Avatar.prefab".into(),
                "Avatar".into(),
                &format!("--- !u!114 &1\nMonoBehaviour:\n{fields}"),
                false,
            );
            assert_eq!(prefab.has_avatar_descriptor, expected, "{fields}");
        }
    }

    #[test]
    fn quest_handles_malformed_empty_and_binary_yaml() {
        let (tmp, dir) = unity_fixture();
        fixture(tmp.path(), "Assets/Empty.controller", "");
        fixture(tmp.path(), "Assets/Empty.prefab", "");
        fixture(
            tmp.path(),
            "Assets/Malformed.controller",
            "--- !u!91 &1\nAnimatorController:\n  m_AnimatorLayers:\n    - serializedVersion: 5\n",
        );
        fs::write(
            tmp.path().join("Assets/Binary.prefab"),
            [0xff, 0x00, 0xfe, 0x01, b'\n'],
        )
        .unwrap();
        let scan = quest_scan(&dir, SCAN_LIMIT, SCAN_TIME).unwrap();
        assert!(!scan.truncated);
        assert_eq!(scan.animators.len(), 2);
        assert_eq!(scan.prefabs.len(), 2);
        let empty_controller = scan
            .animators
            .iter()
            .find(|a| a.relative_path == "Assets/Empty.controller")
            .unwrap();
        assert_eq!(empty_controller.name, "Empty");
        assert_eq!(empty_controller.state_count, 0);
        assert_eq!(empty_controller.layer_count, 0);
        let binary = scan
            .prefabs
            .iter()
            .find(|p| p.relative_path == "Assets/Binary.prefab")
            .unwrap();
        assert_eq!(binary.name, "Binary");
        assert!(!binary.has_avatar_descriptor);
        assert_eq!(binary.skinned_mesh_count + binary.mesh_renderer_count, 0);
    }

    #[test]
    fn quest_skips_packages_and_caps_animators_and_prefabs() {
        let (tmp, dir) = unity_fixture();
        for i in 0..51 {
            fixture(
                tmp.path(),
                &format!("Assets/c{i}.controller"),
                "--- !u!91 &1\nAnimatorController:\n  m_Name: C\n",
            );
            fixture(
                tmp.path(),
                &format!("Assets/p{i}.prefab"),
                "--- !u!1 &1\nGameObject:\n  m_Name: P\n",
            );
        }
        fixture(
            tmp.path(),
            "Assets/z_mix.controller",
            "--- !u!91 &1\nAnimatorController:\n  m_Name: Mix\n--- !u!1102 &2\nAnimatorState:\n  m_WriteDefaultValues: 1\n--- !u!1102 &3\nAnimatorState:\n  m_WriteDefaultValues: 0\n",
        );
        fixture(
            tmp.path(),
            "Assets/z_avatar.prefab",
            "--- !u!114 &1\nMonoBehaviour:\n  baseAnimationLayers: []\n",
        );
        fixture(
            tmp.path(),
            "Packages/com.example/Ignored.controller",
            "--- !u!91 &1\nAnimatorController:\n  m_Name: Ignored\n",
        );
        fixture(
            tmp.path(),
            "Packages/com.example/Ignored.prefab",
            "--- !u!114 &1\nMonoBehaviour:\n  baseAnimationLayers: []\n",
        );
        let scan = quest_scan(&dir, SCAN_LIMIT, SCAN_TIME).unwrap();
        assert!(scan.truncated);
        assert_eq!(scan.animators.len(), 50);
        assert_eq!(scan.prefabs.len(), 50);
        assert_eq!(scan.animators[0].relative_path, "Assets/z_mix.controller");
        assert_eq!(scan.prefabs[0].relative_path, "Assets/z_avatar.prefab");
        assert!(scan
            .animators
            .iter()
            .all(|a| !a.relative_path.starts_with("Packages/")));
        assert!(scan
            .prefabs
            .iter()
            .all(|p| !p.relative_path.starts_with("Packages/")));
    }

    #[test]
    fn quest_ignores_truncated_prefab_class() {
        let (tmp, dir) = unity_fixture();
        let prefix = "--- !u!114 &1\nMonoBehaviour:\n  m_EditorClassIdentifier: VRCPhysBone";
        let padding = "\n".repeat(QUEST_YAML_LIMIT as usize - prefix.len());
        fixture(
            tmp.path(),
            "Assets/Avatar.prefab",
            &format!("{padding}{prefix}Collider\n"),
        );

        let scan = quest_scan(&dir, SCAN_LIMIT, SCAN_TIME).unwrap();
        assert!(scan.prefabs[0].partial);
        assert_eq!(scan.prefabs[0].phys_bone_count, 0);
    }

    #[test]
    fn quest_ignores_truncated_animator_value() {
        let animator = quest_animator(
            "Assets/Avatar.controller".into(),
            "Avatar".into(),
            "--- !u!1102 &1\nAnimatorState:\n  m_WriteDefaultValues: 1",
            true,
        );
        assert_eq!(animator.state_count, 1);
        assert_eq!(animator.write_defaults_on, 0);
    }

    #[test]
    fn quest_ignores_nested_quotes_in_phys_bone_name() {
        let prefab = quest_prefab(
            "Assets/Avatar.prefab".into(),
            "Avatar".into(),
            "--- !u!114 &1\nMonoBehaviour:\n  m_Name: \"'VRCPhysBone'\"\n",
            false,
        );
        assert_eq!(prefab.phys_bone_count, 0);
    }

    #[test]
    fn quest_yaml_checks_one_byte_past_the_limit() {
        let (tmp, _) = unity_fixture();
        let path = tmp.path().join("Assets/Avatar.controller");
        let file = fs::File::create(&path).unwrap();
        for (size, expected_partial) in [(QUEST_YAML_LIMIT, false), (QUEST_YAML_LIMIT + 1, true)] {
            file.set_len(size).unwrap();
            let (text, partial) = read_quest_yaml(&path).unwrap();
            assert_eq!(text.len(), QUEST_YAML_LIMIT as usize);
            assert_eq!(partial, expected_partial);
        }
    }

    #[test]
    fn quest_marks_large_yaml_files_partial() {
        let (tmp, dir) = unity_fixture();
        let size = QUEST_YAML_LIMIT + 1;
        for name in ["Large.controller", "Large.prefab"] {
            fs::File::create(tmp.path().join("Assets").join(name))
                .unwrap()
                .set_len(size)
                .unwrap();
        }
        let scan = quest_scan(&dir, SCAN_LIMIT, SCAN_TIME).unwrap();
        assert!(!scan.truncated);
        assert_eq!(scan.animators.len(), 1);
        assert_eq!(scan.prefabs.len(), 1);
        assert!(scan.animators[0].partial);
        assert!(scan.prefabs[0].partial);
        assert_eq!(scan.animators[0].name, "Large");
        assert_eq!(scan.prefabs[0].name, "Large");
    }

    fn fixture(root: &Path, path: &str, content: &str) {
        let target = root.join(path);
        fs::create_dir_all(target.parent().unwrap()).unwrap();
        fs::write(target, content).unwrap();
    }

    #[test]
    fn scans_android_player_flags_only_in_player_settings() {
        let root = tempfile::tempdir().unwrap();
        fixture(
            root.path(),
            "ProjectSettings/QualitySettings.asset",
            "m_ActiveColorSpace: 9",
        );
        for (backend, arch, color, expected) in [(1, 3, 1, "true"), (0, 5, 0, "false")] {
            fixture(root.path(), "ProjectSettings/ProjectSettings.asset",
                &format!("PlayerSettings:\n  scriptingBackend:\n    Standalone: 0\n    Android: {backend} # backend\n  other:\n    Android: 9\n  AndroidTargetArchitectures: {arch}\n  m_ActiveColorSpace: {color}"));
            let settings = scan(root.path(), SCAN_LIMIT, SCAN_TIME, |_| true)
                .unwrap()
                .unity_settings;
            assert_eq!(settings["scriptingBackend.Android"], backend.to_string());
            assert_eq!(settings["AndroidTargetArchitectures"], arch.to_string());
            assert_eq!(settings["m_ActiveColorSpace"], color.to_string());
            for label in ["Android IL2CPP", "Android ARM64", "Linear Color Space"] {
                assert_eq!(settings[label], expected);
            }
        }
    }

    #[test]
    fn scans_mobile_renderer_passthrough_and_godot_xr_settings() {
        let root = tempfile::tempdir().unwrap();
        fixture(root.path(), "Config/DefaultEngine.ini",
            "[/Script/Engine.RendererSettings]\nvr.InstancedStereo=True\nr.MobileHDR=False\nr.MobileMSAA=4 ; samples\n[XR]\nbInsightPassthroughEnabled=True");
        fixture(root.path(), "project.godot",
            "[xr]\nopenxr/foveation_level=2\n[rendering]\nvrs/mode=1\n[display]\nwindow/vsync/vsync_mode=0");
        let report = scan(root.path(), SCAN_LIMIT, SCAN_TIME, |_| true).unwrap();
        assert_eq!(report.unreal_settings["vr.InstancedStereo"], "True");
        assert_eq!(report.unreal_settings["r.MobileHDR"], "False");
        assert_eq!(report.unreal_settings["r.MobileMSAA"], "4");
        assert_eq!(report.unreal_settings["bInsightPassthroughEnabled"], "True");
        assert_eq!(report.godot_settings["xr/openxr/foveation_level"], "2");
        assert_eq!(report.godot_settings["rendering/vrs/mode"], "1");
        assert_eq!(
            report.godot_settings["display/window/vsync/vsync_mode"],
            "0"
        );
    }

    #[test]
    fn scans_unity_fixture_and_reports_xr_packages() {
        let root = tempfile::tempdir().unwrap();
        fixture(
            root.path(),
            "Packages/manifest.json",
            r#"{"dependencies":{"com.unity.xr.openxr":"1.0","com.unity.xr.interaction.toolkit":"2.0","com.unity.render-pipelines.universal":"17.0"}}"#,
        );
        fixture(
            root.path(),
            "ProjectSettings/ProjectSettings.asset",
            "  stereoRenderingPath: 1",
        );
        fixture(
            root.path(),
            "ProjectSettings/QualitySettings.asset",
            "  antiAliasing: 4",
        );
        fixture(root.path(), "Library/not-counted.blend", "");
        let report = scan(root.path(), SCAN_LIMIT, SCAN_TIME, |_| true).unwrap();
        assert_eq!(report.engines, ["Unity"]);
        assert_eq!(report.unity_packages.len(), 3);
        assert_eq!(report.unity_settings["antiAliasing"], "4");
        assert_eq!(report.files_scanned, 3);
    }

    #[test]
    fn scans_unreal_fixture_and_reports_stereo_settings() {
        let root = tempfile::tempdir().unwrap();
        fixture(root.path(), "VR.uproject", "{}");
        fixture(root.path(), "Config/DefaultEngine.ini", "[/Script/Engine.RendererSettings]\nvr.MobileMultiView=True\nr.MobileHDR=False\nr.MSAACount=4\nr.ForwardShading=True");
        let report = scan(root.path(), SCAN_LIMIT, SCAN_TIME, |_| true).unwrap();
        assert_eq!(report.engines, ["Unreal"]);
        assert_eq!(report.unreal_settings.len(), 4);
        assert_eq!(report.unreal_settings["vr.MobileMultiView"], "True");
    }

    #[test]
    fn rejects_paths_outside_the_selected_root() {
        let root = tempfile::tempdir().unwrap();
        let directory = Directory::open_tree(root.path()).unwrap();
        for path in [
            "../escape",
            "/absolute",
            "C:\\outside",
            "safe\\..\\escape",
            "file:stream",
            "NUL.cs",
        ] {
            assert!(write_files(
                &directory,
                vec![ExportFile {
                    relative_path: path.into(),
                    content: "test".into()
                }]
            )
            .is_err());
        }
        assert!(fs::read_dir(root.path()).unwrap().next().is_none());
    }

    #[test]
    #[cfg(unix)]
    fn does_not_follow_symlinks() {
        let root = tempfile::tempdir().unwrap();
        let directory = Directory::open_tree(root.path()).unwrap();
        let outside = tempfile::tempdir().unwrap();
        fixture(outside.path(), "hidden.blend", "");
        std::os::unix::fs::symlink(outside.path(), root.path().join("link")).unwrap();
        std::os::unix::fs::symlink(
            outside.path().join("hidden.blend"),
            root.path().join("alias.blend"),
        )
        .unwrap();
        assert_eq!(
            scan(root.path(), SCAN_LIMIT, SCAN_TIME, |_| true)
                .unwrap()
                .files_scanned,
            0
        );
        for path in ["link/escape", "alias.blend"] {
            assert!(write_files(
                &directory,
                vec![ExportFile {
                    relative_path: path.into(),
                    content: "bad".into()
                }]
            )
            .is_err());
        }
        assert!(!outside.path().join("escape").exists());
        assert!(fs::read(outside.path().join("hidden.blend"))
            .unwrap()
            .is_empty());
    }

    #[test]
    fn exports_multiple_files_without_replacing_existing_code() {
        let root = tempfile::tempdir().unwrap();
        let directory = Directory::open_tree(root.path()).unwrap();
        let files = || {
            vec![
                ExportFile {
                    relative_path: "Assets/Forge/Tool.cs".into(),
                    content: "tool".into(),
                },
                ExportFile {
                    relative_path: "Assets/README.md".into(),
                    content: "guide".into(),
                },
            ]
        };
        assert_eq!(write_files(&directory, files()).unwrap(), 2);
        assert_eq!(
            fs::read_to_string(root.path().join("Assets/Forge/Tool.cs")).unwrap(),
            "tool"
        );
        assert!(write_files(&directory, files()).is_err());
        assert_eq!(
            fs::read_to_string(root.path().join("Assets/README.md")).unwrap(),
            "guide"
        );
    }

    #[test]
    #[cfg(target_os = "linux")]
    fn rejects_export_after_the_selected_directory_moves() {
        let parent = tempfile::tempdir().unwrap();
        let root = parent.path().join("selected");
        fs::create_dir(&root).unwrap();
        let directory = Directory::open_tree(&root).unwrap();
        fs::rename(&root, parent.path().join("moved")).unwrap();
        fs::create_dir(&root).unwrap();
        assert!(write_files(
            &directory,
            vec![ExportFile {
                relative_path: "tool.cs".into(),
                content: "test".into()
            }]
        )
        .is_err());
        assert!(!root.join("tool.cs").exists());
        assert!(!parent.path().join("moved/tool.cs").exists());
    }

    #[test]
    fn stops_at_file_count_and_time_limits() {
        let root = tempfile::tempdir().unwrap();
        fixture(root.path(), "one.blend", "");
        fixture(root.path(), "two.blend", "");
        let report = scan(root.path(), 1, SCAN_TIME, |_| true).unwrap();
        assert_eq!(report.files_scanned, 1);
        assert_eq!(report.limit, Some("files"));
        let report = scan(root.path(), SCAN_LIMIT, Duration::ZERO, |_| true).unwrap();
        assert_eq!(report.files_scanned, 0);
        assert_eq!(report.limit, Some("time"));
    }
}

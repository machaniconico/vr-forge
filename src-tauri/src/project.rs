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
const IGNORED: &[&str] = &[
    "Library",
    "Temp",
    "Intermediate",
    "Saved",
    "node_modules",
    ".git",
    "target",
];

#[derive(Default)]
pub(crate) struct ProjectSelection(Mutex<Option<Directory>>);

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
    if !before.is_file() || before.len() > CONFIG_LIMIT {
        return Err(io::Error::other("Unsupported or oversized config"));
    }
    let file = open_project_entry(path)?;
    let opened = file.metadata()?;
    if !opened.is_file() || crate::storage::is_link(&opened) {
        return Err(io::Error::other("Unsafe project config"));
    }
    #[cfg(target_os = "linux")]
    if !same_inode(before, &opened) {
        return Err(io::Error::other("Project config changed while opening"));
    }
    let mut content = String::new();
    file.take(CONFIG_LIMIT + 1).read_to_string(&mut content)?;
    if content.len() as u64 > CONFIG_LIMIT {
        return Err(io::Error::other("Oversized config"));
    }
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
        if manifest || settings || unreal_config {
            unity |= manifest || settings;
            let Ok(content) = read_config(&access_path, &meta) else {
                report.skipped_entries += 1;
                continue;
            };
            if manifest {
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
                        "vr.MobileMultiView",
                        "r.MobileHDR",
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
        let directory = if for_export.unwrap_or(true) {
            Some(Directory::open_tree(&path).map_err(|err| err.to_string())?)
        } else {
            None
        };
        Ok::<_, String>(Some((path, directory)))
    })
    .await
    .map_err(|err| err.to_string())??;
    let (path, directory) = folder.unzip();
    *selection.0.lock().map_err(|err| err.to_string())? = directory.flatten();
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
        .0
        .lock()
        .map_err(|err| err.to_string())?
        .take()
        .filter(|directory| directory.path == Path::new(&target_dir))
        .ok_or("Select the export directory with the folder picker first")?;
    tauri::async_runtime::spawn_blocking(move || write_files(&selected, files))
        .await
        .map_err(|err| err.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture(root: &Path, path: &str, content: &str) {
        let target = root.join(path);
        fs::create_dir_all(target.parent().unwrap()).unwrap();
        fs::write(target, content).unwrap();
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

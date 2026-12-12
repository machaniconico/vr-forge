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

fn load_workspace(path: &Path) -> Result<Option<Value>, String> {
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map(Some)
            .map_err(|err| format!("Could not parse {}: {err}", path.display())),
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(None),
        Err(err) => Err(format!("Could not read {}: {err}", path.display())),
    }
}

fn write_atomically(path: &Path, content: &[u8]) -> io::Result<()> {
    let directory = path
        .parent()
        .ok_or_else(|| io::Error::new(ErrorKind::InvalidInput, "missing parent directory"))?;
    let mut temporary = NamedTempFile::new_in(directory)?;
    temporary.write_all(content)?;
    temporary.as_file().sync_all()?;
    temporary.persist(path)?;
    Ok(())
}

#[tauri::command]
pub(crate) fn load_workspace_data(app: AppHandle) -> Result<Option<Value>, String> {
    load_workspace(&workspace_path(&app)?)
}

#[tauri::command]
pub(crate) fn save_workspace_data(app: AppHandle, data: Value) -> Result<(), String> {
    let path = workspace_path(&app)?;
    let directory = path.parent().ok_or("Missing workspace data directory")?;
    fs::create_dir_all(directory)
        .map_err(|err| format!("Could not create {}: {err}", directory.display()))?;
    let content = serde_json::to_vec_pretty(&data).map_err(|err| err.to_string())?;
    write_atomically(&path, &content)
        .map_err(|err| format!("Could not save {}: {err}", path.display()))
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
    let content = STANDARD.decode(png_base64).map_err(|err| err.to_string())?;
    if !content.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("PNG データが無効です".into());
    }
    export_file(app, default_name, content).await
}

fn sanitize_relative_path(path: &str) -> Result<PathBuf, String> {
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

        assert_eq!(load_workspace(&path).unwrap(), None);
        for data in [json!({"progress": [1, 2]}), json!({"progress": [3]})] {
            write_atomically(&path, &serde_json::to_vec(&data).unwrap()).unwrap();
            assert_eq!(load_workspace(&path).unwrap(), Some(data));
        }
    }
}

use crate::program::{find_executable, path_entries};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use std::{
    collections::HashMap,
    env,
    fs::File,
    io::{BufRead, BufReader, Read, Seek},
    path::{Path, PathBuf},
    process::{Child, Command, ExitStatus, Stdio},
    sync::{
        atomic::{AtomicU64, Ordering},
        mpsc, Arc, Mutex,
    },
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{ipc::Channel, AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

type Response<T> = Result<T, String>;
pub(crate) async fn worker<T: Send + 'static>(
    job: impl FnOnce() -> Response<T> + Send + 'static,
) -> Response<T> {
    tauri::async_runtime::spawn_blocking(job)
        .await
        .map_err(|e| e.to_string())?
}

fn adb_path() -> Response<PathBuf> {
    let mut paths = path_entries();
    paths.retain(|p| p.is_absolute());
    let mut roots: Vec<_> = ["ANDROID_SDK_ROOT", "ANDROID_HOME"]
        .into_iter()
        .filter_map(env::var_os)
        .map(PathBuf::from)
        .collect();
    if let Some(home) = env::var_os("HOME").map(PathBuf::from) {
        roots.extend([home.join("Android/Sdk"), home.join("Library/Android/sdk")]);
    }
    if let Some(local) = env::var_os("LOCALAPPDATA") {
        roots.push(PathBuf::from(local).join("Android/Sdk"));
    }
    #[cfg(target_os = "linux")]
    roots.extend([
        PathBuf::from("/opt/android-sdk"),
        PathBuf::from("/usr/lib/android-sdk"),
    ]);
    paths.extend(
        roots
            .into_iter()
            .filter(|p| p.is_absolute())
            .map(|p| p.join("platform-tools")),
    );
    find_executable(&paths, "adb").ok_or_else(|| "ADB が見つかりません".into())
}

fn validate_serial(value: &str) -> Response<()> {
    if value.is_empty()
        || value.len() > 255
        || value.starts_with('-')
        || !value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-:".contains(&b))
    {
        return Err("シリアル番号が無効です".into());
    }
    Ok(())
}

fn validate_package_name(value: &str) -> Response<()> {
    validate_serial(value).map_err(|_| "パッケージ名が無効です".into())
}

pub(crate) fn command(path: &Path, serial: Option<&str>) -> Response<Command> {
    let mut cmd = Command::new(path);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    cmd.stdin(Stdio::null());
    if let Some(id) = serial {
        validate_serial(id)?;
        cmd.args(["-s", id]);
    }
    Ok(cmd)
}

// Anonymous files keep binary stdout separate and avoid blocking on full pipes.
fn capture_output(
    cmd: &mut Command,
    seconds: u64,
    recording: Option<&AdbRecordingState>,
) -> Response<(ExitStatus, File, File)> {
    let err = |e: std::io::Error| format!("ADB: {e}");
    let out = tempfile::tempfile().map_err(err)?;
    let errors = tempfile::tempfile().map_err(err)?;
    cmd.stdout(out.try_clone().map_err(err)?)
        .stderr(errors.try_clone().map_err(err)?);
    let child = match recording {
        Some(state) => state.spawn(cmd)?,
        None => Arc::new(Mutex::new(cmd.spawn().map_err(err)?)),
    };
    let start = Instant::now();
    let status = loop {
        let result = child.lock().unwrap_or_else(|e| e.into_inner()).try_wait();
        match result {
            Ok(Some(status)) => break Ok(status),
            Ok(None) if start.elapsed() < Duration::from_secs(seconds) => {
                thread::sleep(Duration::from_millis(25))
            }
            result => {
                terminate(&child);
                break Err(result
                    .err()
                    .map(err)
                    .unwrap_or_else(|| "ADB がタイムアウトしました".into()));
            }
        }
    };
    if let Some(state) = recording {
        state.lock().child.take();
    }
    Ok((status?, out, errors))
}

fn failure_output(mut out: File, mut errors: File) -> Response<Vec<u8>> {
    let err = |e: std::io::Error| format!("ADB: {e}");
    out.rewind().map_err(err)?;
    errors.rewind().map_err(err)?;
    let mut bytes = Vec::new();
    errors
        .chain(out)
        .take(4096)
        .read_to_end(&mut bytes)
        .map_err(err)?;
    Ok(bytes)
}

fn execution_error(status: ExitStatus, bytes: &[u8]) -> String {
    format!(
        "ADB の実行に失敗しました ({status}) {}",
        String::from_utf8_lossy(bytes).trim()
    )
}

fn successful_stdout(
    cmd: &mut Command,
    seconds: u64,
    recording: Option<&AdbRecordingState>,
) -> Response<File> {
    let (status, out, errors) = capture_output(cmd, seconds, recording)?;
    if !status.success() {
        return Err(execution_error(status, &failure_output(out, errors)?));
    }
    Ok(out)
}

fn output(
    cmd: &mut Command,
    seconds: u64,
    recording: Option<&AdbRecordingState>,
) -> Response<Vec<u8>> {
    let mut out = successful_stdout(cmd, seconds, recording)?;
    let err = |e: std::io::Error| format!("ADB: {e}");
    out.rewind().map_err(err)?;
    let mut bytes = Vec::new();
    const MAX: u64 = 64 * 1024 * 1024;
    out.take(MAX + 1).read_to_end(&mut bytes).map_err(err)?;
    if bytes.len() as u64 > MAX {
        return Err("ADB の出力が大きすぎます".into());
    }
    Ok(bytes)
}

pub(crate) fn run(cmd: &mut Command, seconds: u64) -> Response<String> {
    run_command(cmd, seconds, None)
}

fn run_command(
    cmd: &mut Command,
    seconds: u64,
    recording: Option<&AdbRecordingState>,
) -> Response<String> {
    let result = String::from_utf8_lossy(&output(cmd, seconds, recording)?)
        .trim()
        .to_owned();
    if result.contains("** No activities found") {
        return Err("起動できるアクティビティがありません".into());
    }
    if result.lines().any(|line| line.starts_with("Failure")) {
        return Err(format!("ADB の実行に失敗しました {result}"));
    }
    Ok(result)
}

fn device(serial: &str) -> Response<Command> {
    command(&adb_path()?, Some(serial))
}

const SDCARD: &str = "/sdcard";
const DEVICE_FILE_TRANSFER_TIMEOUT_SECS: u64 = 900;

fn validate_device_sdcard_path(path: &str) -> Response<String> {
    let normalized = path.strip_suffix('/').unwrap_or(path);
    if path.len() > 512
        || !(normalized == SDCARD || normalized.starts_with("/sdcard/"))
        || normalized.split('/').skip(2).any(|part| {
            matches!(part, "" | "." | "..") || part.starts_with('-')
        })
        || path
            .chars()
            .any(|c| c.is_control() || matches!(c, '\'' | '\\'))
    {
        return Err("/sdcard 内の有効なパスを指定してください".into());
    }
    Ok(normalized.to_owned())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DeviceFileEntry {
    name: String,
    path: String,
    is_dir: bool,
    size_bytes: Option<u64>,
    modified: String,
}

fn parse_ls_entries(raw: &str, dir: &str) -> Vec<DeviceFileEntry> {
    let mut entries: Vec<_> = raw
        .lines()
        .filter_map(|line| {
            let is_dir = match line.as_bytes().first()? {
                b'd' => true,
                b'-' => false,
                _ => return None,
            };
            // Toybox: mode links owner group bytes YYYY-MM-DD HH:MM name
            let mut rest = line;
            let mut field = || {
                let (value, tail) = rest.trim_start_matches(' ').split_once(' ')?;
                rest = tail;
                Some(value)
            };
            for _ in 0..4 {
                field()?;
            }
            let size = field()?.parse::<u64>().ok()?;
            let date = field()?;
            let time = field()?;
            let name = rest;
            if name.contains('/') || name.is_empty() {
                return None;
            }
            let path = validate_device_sdcard_path(&format!("{dir}/{name}")).ok()?;
            Some(DeviceFileEntry {
                name: name.to_owned(),
                path,
                is_dir,
                size_bytes: (!is_dir).then_some(size),
                modified: format!("{date} {time}"),
            })
        })
        .collect();
    entries.sort_unstable_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.cmp(&b.name)));
    entries.truncate(500);
    entries
}

fn check_shell_test(cmd: &mut Command, false_message: &str) -> Response<()> {
    let (status, out, errors) = capture_output(cmd, 5, None)?;
    if status.success() {
        return Ok(());
    }
    let diagnostic = failure_output(out, errors)?;
    // A false shell test exits with 1 and prints nothing. ADB can also exit with 1.
    if status.code() == Some(1) && diagnostic.is_empty() {
        return Err(false_message.into());
    }
    Err(execution_error(status, &diagnostic))
}

// /sdcard itself is an Android alias. Reject links below it, including intermediate
// components of manually entered paths. adb shell joins argv, so quote every operand.
fn check_remote(serial: &str, path: &str, directory: bool) -> Response<()> {
    let path = validate_device_sdcard_path(path)?;
    let mut prefix = SDCARD.to_owned();
    for part in path.split('/').skip(2) {
        prefix.push('/');
        prefix.push_str(part);
        check_shell_test(
            device(serial)?.args(["shell", "test", "!", "-L", &format!("'{prefix}'")]),
            "リンクを含むパスは使用できません",
        )?;
    }
    let kind = if directory { "-d" } else { "-f" };
    check_shell_test(
        device(serial)?.args(["shell", "test", kind, &format!("'{path}'")]),
        "端末のパスとアクセス権限を確認してください",
    )
}

#[tauri::command]
pub(crate) async fn adb_list_device_files(
    serial: String,
    remote_dir: String,
) -> Response<Vec<DeviceFileEntry>> {
    worker(move || {
        validate_serial(&serial)?;
        let dir = validate_device_sdcard_path(&remote_dir)?;
        check_remote(&serial, &dir, true)?;
        // The slash lists the contents even when /sdcard is a symlink.
        let bytes = output(
            device(&serial)?.args(["shell", "ls", "-la", "--", &format!("'{dir}/'")]),
            15,
            None,
        )?;
        Ok(parse_ls_entries(&String::from_utf8_lossy(&bytes), &dir))
    })
    .await
}

#[tauri::command]
pub(crate) async fn adb_pull_device_file(
    app: AppHandle,
    serial: String,
    remote_path: String,
) -> Response<Option<String>> {
    worker(move || {
        validate_serial(&serial)?;
        let remote = validate_device_sdcard_path(&remote_path)?;
        if remote == SDCARD {
            return Err("保存するファイルを選択してください".into());
        }
        let name = remote.rsplit('/').next().unwrap_or_default();
        let Some(file) = app.dialog().file().set_file_name(name).blocking_save_file() else {
            return Ok(None);
        };
        let path = file.into_path().map_err(|e| e.to_string())?;
        crate::storage::validate_video_destination(&path).map_err(|e| e.to_string())?;
        let staging = tempfile::tempdir_in(path.parent().ok_or("保存先が無効です")?)
            .map_err(|e| e.to_string())?;
        let local = staging.path().join("download");
        check_remote(&serial, &remote, false)?;
        run(
            device(&serial)?.args(["pull", "--", &remote]).arg(&local),
            DEVICE_FILE_TRANSFER_TIMEOUT_SECS,
        )?;
        if !local
            .symlink_metadata()
            .is_ok_and(|m| m.is_file() && !crate::storage::is_link(&m))
        {
            return Err("通常ファイルを取得できませんでした".into());
        }
        std::fs::rename(local, &path).map_err(|e| format!("保存できませんでした。{e}"))?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
}

fn push_destination(local: &Path, dir: &str) -> Response<String> {
    let meta = local.symlink_metadata().map_err(|e| e.to_string())?;
    if !local.is_absolute()
        || !meta.is_file()
        || crate::storage::is_link(&meta)
        || meta.len() > 512 * 1024 * 1024
    {
        return Err("512 MiB 以下の通常ファイルを選択してください".into());
    }
    let name = local
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or("ファイル名が無効です")?;
    validate_device_sdcard_path(&format!("{dir}/{name}"))
}

#[tauri::command]
pub(crate) async fn adb_push_device_file(
    app: AppHandle,
    serial: String,
    remote_dir: String,
) -> Response<Option<String>> {
    worker(move || {
        validate_serial(&serial)?;
        let dir = validate_device_sdcard_path(&remote_dir)?;
        let Some(file) = app.dialog().file().blocking_pick_file() else {
            return Ok(None);
        };
        let local = file.into_path().map_err(|e| e.to_string())?;
        let remote = push_destination(&local, &dir)?;
        check_remote(&serial, &dir, true)?;
        let quoted = format!("'{remote}'");
        for flag in ["-L", "-e"] {
            check_shell_test(
                device(&serial)?.args(["shell", "test", "!", flag, &quoted]),
                "送信先に同名のファイルが既に存在します",
            )?;
        }
        run(
            device(&serial)?.args(["push", "--"]).arg(local).arg(&dir),
            DEVICE_FILE_TRANSFER_TIMEOUT_SECS,
        )?;
        Ok(Some(remote))
    })
    .await
}

#[derive(Serialize)]
pub(crate) struct AdbStatus {
    available: bool,
    path: Option<PathBuf>,
    version: Option<String>,
}

#[tauri::command]
pub(crate) async fn detect_adb() -> Response<AdbStatus> {
    worker(|| {
        let path = adb_path().ok();
        let version = path
            .as_ref()
            .and_then(|p| run(command(p, None).ok()?.arg("version"), 4).ok());
        Ok(AdbStatus {
            available: version.is_some(),
            path,
            version,
        })
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AdbDevice {
    serial: String,
    state: String,
    connection: &'static str,
    model: Option<String>,
    manufacturer: Option<String>,
    api: Option<u32>,
    battery: Option<u8>,
    temperature: Option<f32>,
    resolution: Option<String>,
}

fn parse_devices_output(raw: &str) -> Vec<AdbDevice> {
    raw.lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            let serial = fields.next()?;
            let state = fields.next()?;
            if validate_serial(serial).is_err()
                || line.trim().starts_with("List of devices")
                || !matches!(
                    state,
                    "device"
                        | "offline"
                        | "unauthorized"
                        | "authorizing"
                        | "connecting"
                        | "no"
                        | "recovery"
                        | "sideload"
                        | "bootloader"
                        | "rescue"
                )
            {
                return None;
            }
            let model = fields
                .find_map(|s| s.strip_prefix("model:"))
                .map(|s| s.replace('_', " "));
            Some(AdbDevice {
                serial: serial.into(),
                state: state.into(),
                connection: if serial.contains(':') || serial.contains("_adb-tls-connect") {
                    "Wi-Fi"
                } else {
                    "USB"
                },
                model,
                manufacturer: None,
                api: None,
                battery: None,
                temperature: None,
                resolution: None,
            })
        })
        .collect()
}

fn parse_battery_dumpsys(raw: &str) -> (Option<u8>, Option<f32>) {
    let value = |key: &str| {
        raw.lines()
            .find_map(|l| l.trim().strip_prefix(key))
            .map(str::trim)
    };
    (
        value("level:")
            .and_then(|v| v.parse().ok())
            .filter(|v| *v <= 100),
        value("temperature:")
            .and_then(|v| v.parse::<i32>().ok())
            .map(|v| v as f32 / 10.0),
    )
}

fn parse_wm_size(raw: &str) -> Option<String> {
    raw.lines().rev().find_map(|l| {
        let (key, size) = l.trim().split_once(": ")?;
        let (w, h) = size.split_once('x')?;
        (matches!(key, "Physical size" | "Override size")
            && w.parse::<u32>().ok()? > 0
            && h.parse::<u32>().ok()? > 0)
            .then(|| size.into())
    })
}

#[tauri::command]
pub(crate) async fn adb_list_devices() -> Response<Vec<AdbDevice>> {
    worker(|| {
        let path = adb_path()?;
        let mut devices =
            parse_devices_output(&run(command(&path, None)?.args(["devices", "-l"]), 8)?);
        for d in devices.iter_mut().filter(|d| d.state == "device") {
            let shell = |args: &[&str]| {
                run(
                    command(&path, Some(&d.serial))
                        .ok()?
                        .arg("shell")
                        .args(args),
                    2,
                )
                .ok()
                .filter(|s| !s.is_empty())
            };
            if let Some(raw) = shell(&["dumpsys", "battery"]) {
                (d.battery, d.temperature) = parse_battery_dumpsys(&raw);
            }
            d.resolution = shell(&["wm", "size"]).and_then(|s| parse_wm_size(&s));
            d.api = shell(&["getprop", "ro.build.version.sdk"]).and_then(|v| v.parse().ok());
            d.manufacturer = shell(&["getprop", "ro.product.manufacturer"]);
            d.model = shell(&["getprop", "ro.product.model"]).or(d.model.take());
        }
        Ok(devices)
    })
    .await
}

#[tauri::command]
pub(crate) async fn adb_list_packages(
    serial: String,
    third_party_only: bool,
) -> Response<Vec<String>> {
    worker(move || {
        let mut cmd = device(&serial)?;
        cmd.args(["shell", "pm", "list", "packages"]);
        if third_party_only {
            cmd.arg("-3");
        }
        let mut packages: Vec<_> = run(&mut cmd, 10)?
            .lines()
            .filter_map(|l| l.strip_prefix("package:"))
            .filter(|p| validate_package_name(p).is_ok())
            .map(String::from)
            .collect();
        packages.sort();
        Ok(packages)
    })
    .await
}

#[tauri::command]
pub(crate) async fn adb_pick_apk_file(app: AppHandle) -> Response<Option<String>> {
    worker(move || {
        app.dialog()
            .file()
            .add_filter("Android APK", &["apk"])
            .blocking_pick_file()
            .map(|f| {
                f.into_path()
                    .map(|p| p.to_string_lossy().into_owned())
                    .map_err(|e| e.to_string())
            })
            .transpose()
    })
    .await
}

pub(crate) fn has_extension(p: &Path, ext: &str) -> bool {
    p.is_absolute() && p.extension().is_some_and(|e| e.eq_ignore_ascii_case(ext))
}

#[tauri::command]
pub(crate) async fn adb_install_apk(serial: String, apk_path: String) -> Response<String> {
    worker(move || {
        let p = Path::new(&apk_path);
        if !inspect_apk(p)?.exists {
            return Err("有効な APK ファイルを選択してください".into());
        }
        run(device(&serial)?.args(["install", "-r"]).arg(p), 180)
    })
    .await
}

#[tauri::command]
pub(crate) async fn adb_launch_package(serial: String, package: String) -> Response<String> {
    worker(move || {
        validate_package_name(&package)?;
        run(
            device(&serial)?.args([
                "shell",
                "monkey",
                "-p",
                &package,
                "-c",
                "android.intent.category.LAUNCHER",
                "1",
            ]),
            15,
        )
    })
    .await
}

#[tauri::command]
pub(crate) async fn adb_uninstall_package(serial: String, package: String) -> Response<String> {
    worker(move || {
        validate_package_name(&package)?;
        run(device(&serial)?.args(["uninstall", &package]), 60)
    })
    .await
}

#[tauri::command]
pub(crate) async fn adb_setup_reverse(serial: String, port: u16) -> Response<String> {
    worker(move || {
        if port < 1024 {
            return Err("ポートは 1024〜65535 で指定してください".into());
        }
        let tcp = format!("tcp:{port}");
        run(device(&serial)?.args(["reverse", &tcp, &tcp]), 8)
    })
    .await
}

#[tauri::command]
pub(crate) async fn adb_capture_screenshot(serial: String) -> Response<String> {
    worker(move || {
        let bytes = output(
            device(&serial)?.args(["exec-out", "screencap", "-p"]),
            20,
            None,
        )?;
        if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            return Err("PNG データが無効です".into());
        }
        Ok(format!("data:image/png;base64,{}", STANDARD.encode(bytes)))
    })
    .await
}

#[derive(Default)]
pub(crate) struct AdbRecordingState(Mutex<ManagedProcess>);

#[derive(Default)]
struct ManagedProcess {
    exiting: bool,
    child: Option<Arc<Mutex<Child>>>,
}

impl AdbRecordingState {
    fn lock(&self) -> std::sync::MutexGuard<'_, ManagedProcess> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn spawn(&self, cmd: &mut Command) -> Response<Arc<Mutex<Child>>> {
        let mut active = self.lock();
        if active.exiting {
            return Err("アプリを終了しています".into());
        }
        let child = Arc::new(Mutex::new(cmd.spawn().map_err(|e| format!("ADB: {e}"))?));
        active.child = Some(child.clone());
        Ok(child)
    }

    pub(crate) fn stop(&self) {
        let mut active = self.lock();
        active.exiting = true;
        if let Some(child) = active.child.take() {
            terminate(&child);
        }
    }
}

fn recording_remote_path() -> String {
    static SEQUENCE: AtomicU64 = AtomicU64::new(0);
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let seq = SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    format!("/sdcard/vr_forge_capture_{millis}_{pid}_{seq}.mp4")
}

#[tauri::command]
pub(crate) async fn adb_record_screen(
    serial: String,
    duration_secs: u32,
    app: AppHandle,
) -> Response<Option<String>> {
    worker(move || {
        validate_serial(&serial)?;
        let Some(file) = app
            .dialog()
            .file()
            .add_filter("MP4", &["mp4"])
            .set_file_name("vr_forge_capture.mp4")
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let path = file.into_path().map_err(|e| e.to_string())?;
        if !has_extension(&path, "mp4") {
            return Err("MP4 の保存先を指定してください".into());
        }
        crate::storage::validate_video_destination(&path).map_err(|e| e.to_string())?;
        // Stage the transfer beside its destination so a failed pull cannot truncate an existing video.
        let staging = tempfile::tempdir_in(path.parent().ok_or("保存先が無効です")?)
            .map_err(|e| e.to_string())?;
        let video = staging.path().join("capture.mp4");
        static RECORDING: Mutex<()> = Mutex::new(());
        let _guard = RECORDING.try_lock().map_err(|_| "別の録画が進行中です")?;
        let sec = duration_secs.clamp(3, 60);
        let remote = recording_remote_path();
        let remote = remote.as_str();
        let adb = adb_path()?;
        let target = || command(&adb, Some(&serial));
        let state = app.state::<AdbRecordingState>();
        let run_recording = |cmd: &mut Command, seconds| run_command(cmd, seconds, Some(&state));
        run_recording(target()?.args(["shell", "test", "!", "-e", remote]), 5).map_err(|_| {
            format!("端末の録画先を確認してください。既存ファイルは上書きできません。{remote}")
        })?;
        let result = run_recording(
            target()?.args([
                "shell",
                "screenrecord",
                "--time-limit",
                &sec.to_string(),
                remote,
            ]),
            u64::from(sec) + 15,
        )
        .and_then(|_| run_recording(target()?.args(["pull", remote]).arg(&video), 90));
        let cleanup = run_recording(target()?.args(["shell", "rm", "-f", remote]), 5);
        result?;
        if !video.metadata().is_ok_and(|m| m.is_file() && m.len() > 0) {
            return Err("録画ファイルを取得できませんでした".into());
        }
        std::fs::rename(&video, &path).map_err(|e| format!("録画を保存できませんでした。{e}"))?;
        cleanup.map_err(|_| {
            format!("MP4 は保存済みです。端末に残った一時ファイルを確認してください。{remote}")
        })?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
}

#[derive(Serialize)]
pub(crate) struct AdbLogLine {
    text: String,
}

fn recent_logcat_command(path: &Path, serial: &str, lines: Option<u32>) -> Response<Command> {
    let mut cmd = command(path, Some(serial))?;
    let clamped = lines.unwrap_or(500).clamp(1, 2000);
    cmd.args(["logcat", "-d", "-v", "time", "-t", &clamped.to_string()]);
    Ok(cmd)
}

const LOGCAT_LIMIT: usize = 2 * 1024 * 1024;

fn recent_logcat_text(mut out: File) -> std::io::Result<String> {
    let start = out.metadata()?.len().saturating_sub(LOGCAT_LIMIT as u64);
    out.seek(std::io::SeekFrom::Start(start))?;
    let mut bytes = Vec::new();
    out.take(LOGCAT_LIMIT as u64).read_to_end(&mut bytes)?;
    // Replacement characters can expand invalid input beyond the byte budget.
    let text = String::from_utf8_lossy(&bytes);
    let offset = text.ceil_char_boundary(text.len().saturating_sub(LOGCAT_LIMIT));
    Ok(text[offset..].to_owned())
}

#[tauri::command]
pub(crate) async fn adb_dump_recent_logcat(serial: String, lines: Option<u32>) -> Response<String> {
    worker(move || {
        let mut cmd = recent_logcat_command(&adb_path()?, &serial, lines)?;
        let out = successful_stdout(&mut cmd, 15, None)?;
        recent_logcat_text(out).map_err(|e| format!("ADB: {e}"))
    })
    .await
}

fn logcat_header(line: &str) -> Option<&str> {
    let line = line.trim_start();
    let (first, rest) = line.split_once(char::is_whitespace).unwrap_or((line, ""));
    if matches!(
        first.as_bytes(),
        [b'0'..=b'9', b'0'..=b'9', b'-', b'0'..=b'9', b'0'..=b'9']
    ) {
        let (time, header) = rest.trim_start().split_once(char::is_whitespace)?;
        return matches!(
            time.as_bytes(),
            [b'0'..=b'9', b'0'..=b'9', b':', b'0'..=b'9', b'0'..=b'9', ..]
        )
        .then(|| header.trim_start());
    }
    Some(line)
}

fn matches_logcat_filter(line: &str, preset: &str, custom: Option<&str>) -> bool {
    if preset == "all" && custom.is_none() {
        return true;
    }
    let lower = line.to_ascii_lowercase();
    if let Some(keyword) = custom {
        return lower.contains(keyword);
    }
    match preset {
        "unity" => lower.contains("unity"),
        "unreal" => {
            lower.contains("unreal")
                || lower
                    .split(|c: char| !c.is_alphanumeric())
                    .any(|word| matches!(word, "ue4" | "ue5"))
                || logcat_header(line)
                    .and_then(|header| match header.as_bytes() {
                        [b'V' | b'D' | b'I' | b'W' | b'E' | b'F' | b'A' | b'S', b'/', ..] => {
                            header[2..].split_once(['(', ':'])
                        }
                        _ => None,
                    })
                    .is_some_and(|(tag, _)| tag.trim().eq_ignore_ascii_case("UE"))
        }
        "openxr" => lower.contains("openxr") || lower.contains("xrloader"),
        "errors" => logcat_header(line)
            .is_some_and(|header| matches!(header.as_bytes(), [b'E' | b'F' | b'A', b'/', ..])),
        _ => false,
    }
}

#[derive(Default)]
pub(crate) struct AdbLogcatState(Mutex<Option<Arc<Mutex<Child>>>>);
fn terminate(child: &Mutex<Child>) {
    let mut process = child.lock().unwrap_or_else(|e| e.into_inner());
    let _ = process.kill();
    let _ = process.wait();
}

impl AdbLogcatState {
    pub(crate) fn stop(&self) {
        if let Some(child) = self.0.lock().unwrap_or_else(|e| e.into_inner()).take() {
            terminate(&child)
        }
    }
}

impl Drop for AdbLogcatState {
    fn drop(&mut self) {
        self.stop()
    }
}

#[tauri::command]
pub(crate) fn adb_stop_logcat(state: State<'_, AdbLogcatState>) {
    state.stop()
}

#[tauri::command]
pub(crate) fn adb_start_logcat(
    state: State<'_, AdbLogcatState>,
    serial: String,
    preset: String,
    custom_filter: Option<String>,
    lines: Channel<Vec<AdbLogLine>>,
) -> Response<()> {
    if !matches!(
        preset.as_str(),
        "all" | "unity" | "unreal" | "openxr" | "errors"
    ) {
        return Err("不明なフィルターです".into());
    }
    let custom = custom_filter
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_ascii_lowercase);
    let mut cmd = device(&serial)?;
    let mut active = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(old) = active.take() {
        terminate(&old)
    }
    let mut child = cmd
        .args(["logcat", "-v", "time"])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    let stdout = child.stdout.take().expect("piped stdout");
    let child = Arc::new(Mutex::new(child));
    *active = Some(child.clone());
    let (send, recv) = mpsc::sync_channel(1024);
    thread::spawn(move || {
        for raw in BufReader::new(stdout).split(b'\n') {
            let Ok(raw) = raw else { break };
            let text = String::from_utf8_lossy(&raw).trim_end().to_owned();
            if matches_logcat_filter(&text, &preset, custom.as_deref())
                && send.send(AdbLogLine { text }).is_err()
            {
                break;
            }
        }
    });
    thread::spawn(move || {
        while let Ok(first) = recv.recv() {
            let mut batch = vec![first];
            thread::sleep(Duration::from_millis(60));
            batch.extend(recv.try_iter().take(255));
            if lines.send(batch).is_err() {
                break;
            }
        }
        terminate(&child);
        // Empty batch signals EOF, including disconnects.
        let _ = lines.send(Vec::new());
    });
    Ok(())
}

fn ipv4(raw: &str) -> Option<std::net::Ipv4Addr> {
    raw.parse::<std::net::Ipv4Addr>()
        .ok()
        .filter(|ip| !ip.is_loopback() && (1..224).contains(&ip.octets()[0]))
}

fn wlan_ip(raw: &str) -> Option<std::net::Ipv4Addr> {
    raw.lines().find_map(|line| {
        let words: Vec<_> = line.split_whitespace().collect();
        if words.first() == Some(&"inet") {
            let (addr, prefix) = words.get(1)?.split_once('/')?;
            if !prefix.bytes().all(|b| b.is_ascii_digit()) || prefix.parse::<u8>().ok()? > 32 {
                return None;
            }
            return ipv4(addr);
        }
        if !words.windows(2).any(|pair| pair == ["dev", "wlan0"]) {
            return None;
        }
        ipv4(words.windows(2).find(|pair| pair[0] == "src")?[1])
    })
}

fn validate_endpoint(endpoint: &str) -> Response<()> {
    if let Some((address, number)) = endpoint.split_once(':') {
        if ipv4(address).is_some()
            && number
                .parse::<u16>()
                .is_ok_and(|p| p >= 1024 && p.to_string() == number)
        {
            return Ok(());
        }
    }
    Err("IPv4 アドレスとポート番号が無効です".into())
}

#[derive(Serialize)]
pub(crate) struct WirelessAdbResult {
    endpoint: String,
    ip: String,
    port: u16,
    message: String,
}

fn enable_wireless(
    port: u16,
    mut invoke: impl FnMut(bool, &[&str], u64) -> Response<String>,
) -> Response<WirelessAdbResult> {
    let ip = invoke(true, &["shell", "ip", "route"], 3)
        .ok()
        .and_then(|raw| wlan_ip(&raw))
        .or_else(|| {
            wlan_ip(&invoke(true, &["shell", "ip", "addr", "show", "wlan0"], 3).ok()?)
        })
        .ok_or("端末の Wi-Fi 接続を確認してください")?
        .to_string();
    invoke(true, &["tcpip", &port.to_string()], 8)?;
    // adbd restarts when switching transports.
    invoke(true, &["wait-for-device"], 8)?;
    let endpoint = format!("{ip}:{port}");
    let message = invoke(false, &["connect", &endpoint], 10)?;
    if message != format!("connected to {endpoint}")
        && message != format!("already connected to {endpoint}")
    {
        return Err(format!("Wi-Fi 接続に失敗しました。{message}"));
    }
    Ok(WirelessAdbResult {
        endpoint,
        ip,
        port,
        message,
    })
}

#[tauri::command]
pub(crate) async fn adb_enable_wireless(
    serial: String,
    port: Option<u16>,
) -> Response<WirelessAdbResult> {
    worker(move || {
        validate_serial(&serial)?;
        let port = port.unwrap_or(5555);
        if port < 1024 {
            return Err("ポートは 1024〜65535 で指定してください".into());
        }
        if serial.contains(':')
            || serial.contains("_adb-tls-connect")
            || serial.starts_with("emulator-")
        {
            return Err("USB 接続の端末を選択してください".into());
        }
        let adb = adb_path()?;
        enable_wireless(port, |target_device, args, seconds| {
            run(
                command(&adb, target_device.then_some(serial.as_str()))?.args(args),
                seconds,
            )
        })
    })
    .await
}

#[tauri::command]
pub(crate) async fn adb_disconnect_wireless(endpoint: String) -> Response<String> {
    worker(move || {
        validate_endpoint(&endpoint)?;
        let message = run(
            command(&adb_path()?, None)?.args(["disconnect", &endpoint]),
            8,
        )?;
        if !message.starts_with("disconnected") {
            return Err(format!("切断できませんでした。{message}"));
        }
        Ok(message)
    })
    .await
}

#[derive(Default, serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct QuestTuningRequest {
    refresh_rate: Option<u16>,
    foveation_level: Option<u8>,
    cpu_level: Option<u8>,
    gpu_level: Option<u8>,
    texture_width: Option<u32>,
    texture_height: Option<u32>,
}

impl QuestTuningRequest {
    fn properties(&self) -> Response<Vec<(&'static str, u32)>> {
        if self
            .refresh_rate
            .is_some_and(|n| !matches!(n, 72 | 80 | 90 | 120))
            || [self.foveation_level, self.cpu_level, self.gpu_level]
                .into_iter()
                .flatten()
                .any(|n| n > 4)
            || [self.texture_width, self.texture_height]
                .into_iter()
                .flatten()
                .any(|n| !(1024..=3072).contains(&n) || n % 64 != 0)
        {
            return Err("Quest の設定値が範囲外です".into());
        }
        let values: Vec<_> = [
            ("debug.oculus.refreshRate", self.refresh_rate.map(u32::from)),
            (
                "debug.oculus.foveation.level",
                self.foveation_level.map(u32::from),
            ),
            ("debug.oculus.cpuLevel", self.cpu_level.map(u32::from)),
            ("debug.oculus.gpuLevel", self.gpu_level.map(u32::from)),
            ("debug.oculus.textureWidth", self.texture_width),
            ("debug.oculus.textureHeight", self.texture_height),
        ]
        .into_iter()
        .filter_map(|(key, value)| Some((key, value?)))
        .collect();
        if values.is_empty() {
            return Err("設定を選択してください".into());
        }
        Ok(values)
    }
}

#[tauri::command]
pub(crate) async fn adb_apply_quest_tuning(
    serial: String,
    request: QuestTuningRequest,
) -> Response<Vec<String>> {
    worker(move || {
        let mut applied = Vec::new();
        for (key, value) in request.properties()? {
            run(
                device(&serial)?.args(["shell", "setprop", key, &value.to_string()]),
                5,
            )
            .map_err(|e| {
                format!(
                    "{} 件を適用後、{key} の設定に失敗しました。{e}",
                    applied.len()
                )
            })?;
            applied.push(format!("{key}={value}"));
        }
        Ok(applied)
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DevicePerfSample {
    timestamp_ms: u64,
    fps: Option<f64>,
    frame_ms: Option<f64>,
    memory_used_mb: Option<u64>,
    memory_total_mb: Option<u64>,
    battery_percent: Option<u8>,
    temperature_c: Option<f32>,
}

fn millis(time: SystemTime) -> u64 {
    time.duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

// SurfaceFlinger --latency: refresh period, then desired/actual/ready times in ns.
// The period alone is a display capability, not measured frame throughput.
fn surface_flinger_latency(raw: &str) -> Option<(i64, Option<f64>)> {
    let mut stamps: Vec<_> = raw
        .lines()
        .skip(1)
        .filter_map(|line| {
            let mut columns = line.split_whitespace();
            columns.next()?.parse::<i64>().ok()?;
            let stamp = columns.next()?.parse::<i64>().ok()?;
            columns.next()?.parse::<i64>().ok()?;
            (stamp > 0 && stamp < i64::MAX).then_some(stamp)
        })
        .collect();
    stamps.sort_unstable();
    stamps.dedup();
    let last_present_ns = *stamps.last()?;
    let gaps: Vec<_> = stamps
        .windows(2)
        .rev()
        .map(|s| s[1] - s[0])
        .take_while(|gap| *gap <= 1_000_000_000)
        .take(120)
        .collect();
    let frame_ms =
        (!gaps.is_empty()).then(|| gaps.iter().sum::<i64>() as f64 / (gaps.len() as f64 * 1e6));
    Some((last_present_ns, frame_ms))
}

#[derive(Default)]
struct PresentHistory(Mutex<HashMap<String, (i64, Instant)>>);

impl PresentHistory {
    fn frame_interval(&self, serial: &str, latency: &str) -> Option<f64> {
        self.frame_interval_at(serial, latency, Instant::now())
    }

    fn frame_interval_at(&self, serial: &str, latency: &str, now: Instant) -> Option<f64> {
        let (last_present_ns, frame_ms) = surface_flinger_latency(latency)?;
        let (prev_stamp, observed_at) = self
            .0
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(serial.to_owned(), (last_present_ns, now))?;
        frame_ms.filter(|_| {
            last_present_ns != prev_stamp
                && now.duration_since(observed_at) <= Duration::from_secs(10)
        })
    }
}

fn vrapi_fps(raw: &str) -> Option<f64> {
    // Read logcat and the epoch clock on the device to avoid host clock skew.
    let (logs, clock) = raw.trim_end().rsplit_once('\n')?;
    let now = clock.trim().parse::<u64>().ok()? as f64;
    const MAX_AGE_SECS: f64 = 3.0;
    logs.lines()
        .filter_map(|line| {
            let mut words = line.split_whitespace();
            let timestamp = words.next()?.parse::<f64>().ok()?;
            // date +%s truncates the current second.
            if !(now - MAX_AGE_SECS..now + 1.0).contains(&timestamp) {
                return None;
            }
            let field = words.find_map(|word| word.strip_prefix("FPS="))?;
            let fps = field.split([',', '/']).next()?.parse::<f64>().ok()?;
            (fps.is_finite() && fps >= 0.0).then_some((timestamp, fps))
        })
        .max_by(|a, b| a.0.total_cmp(&b.0))
        .map(|(_, fps)| fps)
}

fn parse_perf(
    battery: &str,
    memory: &str,
    vrapi_fps: Option<f64>,
    surface_frame_ms: Option<f64>,
) -> DevicePerfSample {
    let (battery_percent, temperature_c) = parse_battery_dumpsys(battery);
    let kb = |key: &str| {
        memory.lines().find_map(|line| {
            line.trim()
                .strip_prefix(key)?
                .trim()
                .strip_suffix("kB")?
                .trim()
                .parse::<u64>()
                .ok()
        })
    };
    let total = kb("MemTotal:").filter(|n| *n > 0);
    let (fps, frame_ms) = match vrapi_fps {
        Some(fps) => (Some(fps), (fps > 0.0).then(|| 1000.0 / fps)),
        None => (surface_frame_ms.map(|ms| 1000.0 / ms), surface_frame_ms),
    };
    DevicePerfSample {
        timestamp_ms: millis(SystemTime::now()),
        battery_percent,
        temperature_c,
        memory_total_mb: total.map(|n| n / 1024),
        memory_used_mb: total
            .and_then(|n| n.checked_sub(kb("MemAvailable:")?))
            .map(|n| n / 1024),
        frame_ms,
        fps,
    }
}

fn present_history() -> &'static PresentHistory {
    static HISTORY: std::sync::OnceLock<PresentHistory> = std::sync::OnceLock::new();
    HISTORY.get_or_init(PresentHistory::default)
}

#[tauri::command]
pub(crate) async fn adb_sample_device_perf(serial: String) -> Response<DevicePerfSample> {
    worker(move || {
        validate_serial(&serial)?;
        let path = adb_path()?;
        let read = |args: &[&str]| run(command(&path, Some(&serial))?.arg("shell").args(args), 3);
        let battery = read(&["dumpsys", "battery"]);
        let memory = read(&["cat", "/proc/meminfo"]);
        let latency = read(&["dumpsys", "SurfaceFlinger", "--latency"]);
        let vrapi = read(&["logcat -d -v epoch -t 1000 -s VrApi; date +%s"])
            .ok()
            .and_then(|raw| vrapi_fps(&raw));
        if battery.is_err() && memory.is_err() && latency.is_err() && vrapi.is_none() {
            return Err("端末に接続できません。接続を確認してください".into());
        }
        let surface_frame_ms = latency
            .ok()
            .and_then(|raw| present_history().frame_interval(&serial, &raw));
        Ok(parse_perf(
            &battery.unwrap_or_default(),
            &memory.unwrap_or_default(),
            vrapi,
            surface_frame_ms,
        ))
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ApkFileInfo {
    exists: bool,
    size_bytes: u64,
    modified_ms: u64,
}

fn inspect_apk(p: &Path) -> Response<ApkFileInfo> {
    if !has_extension(p, "apk") {
        return Err("APK ファイルを選択してください".into());
    }
    match p.metadata() {
        Ok(m) if m.is_file() => Ok(ApkFileInfo {
            exists: true,
            size_bytes: m.len(),
            modified_ms: millis(m.modified().map_err(|e| e.to_string())?),
        }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(ApkFileInfo {
            exists: false,
            size_bytes: 0,
            modified_ms: 0,
        }),
        _ => Err("APK ファイルを確認できません".into()),
    }
}

#[tauri::command]
pub(crate) async fn adb_inspect_apk(apk_path: String) -> Response<ApkFileInfo> {
    worker(move || inspect_apk(Path::new(&apk_path))).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct DeployResult {
    install_message: String,
    launch_message: Option<String>,
}

#[tauri::command]
pub(crate) async fn adb_deploy_and_launch(
    serial: String,
    apk_path: String,
    package_name: Option<String>,
) -> Response<DeployResult> {
    if let Some(name) = &package_name {
        validate_package_name(name)?;
        if name.split('.').any(|part| {
            part.is_empty()
                || !part.as_bytes()[0].is_ascii_alphabetic()
                || !part.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
        }) {
            return Err("パッケージ名が無効です".into());
        }
    }
    let install_message = adb_install_apk(serial.clone(), apk_path).await?;
    let launch_message = match package_name {
        Some(name) => Some(
            adb_launch_package(serial, name)
                .await
                .map_err(|e| format!("インストール済みですが起動に失敗しました。{e}"))?,
        ),
        None => None,
    };
    Ok(DeployResult {
        install_message,
        launch_message,
    })
}

fn scrcpy_path() -> Option<PathBuf> {
    let mut paths = path_entries();
    #[cfg(unix)]
    paths.extend(
        [
            "/opt/homebrew/bin",
            "/usr/local/bin",
            "/usr/bin",
            "/snap/bin",
        ]
        .map(PathBuf::from),
    );
    #[cfg(windows)]
    for (var, dir) in [
        ("ProgramFiles", "scrcpy"),
        ("LOCALAPPDATA", "Programs/scrcpy"),
        ("LOCALAPPDATA", "Microsoft/WinGet/Links"),
        ("USERPROFILE", "scoop/shims"),
        ("ProgramData", "chocolatey/bin"),
    ] {
        if let Some(root) = env::var_os(var) {
            paths.push(PathBuf::from(root).join(dir));
        }
    }
    paths.retain(|p| p.is_absolute());
    find_executable(&paths, "scrcpy")
}

pub(crate) type ScrcpyStatus = AdbStatus;

#[tauri::command]
pub(crate) async fn detect_scrcpy() -> Response<ScrcpyStatus> {
    worker(|| {
        let path = scrcpy_path();
        let version = path
            .as_ref()
            .and_then(|p| run(command(p, None).ok()?.arg("--version"), 4).ok())
            .and_then(|s| s.lines().next().map(str::to_owned));
        Ok(ScrcpyStatus {
            available: version.is_some(),
            path,
            version,
        })
    })
    .await
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct ScrcpyPreset {
    mode: String,
    max_fps: u8,
    bit_rate_mbps: u8,
}

fn scrcpy_args(serial: &str, preset: &ScrcpyPreset, size: Option<&str>) -> Response<Vec<String>> {
    validate_serial(serial)?;
    if !matches!(preset.max_fps, 30 | 60 | 90) || !(4..=20).contains(&preset.bit_rate_mbps) {
        return Err("映像設定が無効です".into());
    }
    let mut args = vec![
        "--serial".into(),
        serial.into(),
        format!("--max-fps={}", preset.max_fps),
        format!("--video-bit-rate={}M", preset.bit_rate_mbps),
    ];
    match preset.mode.as_str() {
        "full" => (),
        "quest-left-eye" | "quest-right-eye" => {
            let (w, h) = size
                .and_then(|s| s.split_once('x'))
                .and_then(|(w, h)| Some((w.parse::<u32>().ok()?, h.parse::<u32>().ok()?)))
                .filter(|(w, h)| *w >= 2 && *h > 0)
                .ok_or("解像度を取得できません。全画面を選択してください")?;
            let x = if preset.mode == "quest-right-eye" {
                w / 2
            } else {
                0
            };
            args.push(format!("--crop={}:{}:{}:0", w / 2, h, x));
        }
        _ => return Err("ミラーリング範囲が無効です".into()),
    }
    Ok(args)
}

#[derive(Default)]
pub(crate) struct ScrcpyState(Mutex<ManagedProcess>);
impl ScrcpyState {
    pub(crate) fn stop(&self, exiting: bool) {
        let mut active = self.0.lock().unwrap_or_else(|e| e.into_inner());
        active.exiting |= exiting;
        if let Some(child) = active.child.take() {
            terminate(&child);
        }
    }
}
impl Drop for ScrcpyState {
    fn drop(&mut self) {
        self.stop(true)
    }
}

#[tauri::command]
pub(crate) fn stop_scrcpy(state: State<'_, ScrcpyState>) {
    state.stop(false);
}

#[tauri::command]
pub(crate) async fn launch_scrcpy(
    app: AppHandle,
    serial: String,
    preset: ScrcpyPreset,
) -> Response<String> {
    worker(move || {
        validate_serial(&serial)?;
        let path = scrcpy_path().ok_or("scrcpy が見つかりません")?;
        let adb = adb_path()?;
        let size = if matches!(preset.mode.as_str(), "quest-left-eye" | "quest-right-eye") {
            parse_wm_size(&run(
                command(&adb, Some(&serial))?.args(["shell", "wm", "size"]),
                4,
            )?)
        } else {
            None
        };
        let mut cmd = command(&path, None)?;
        cmd.args(scrcpy_args(&serial, &preset, size.as_deref())?)
            .env("ADB", adb)
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        let state = app.state::<ScrcpyState>();
        let mut active = state.0.lock().unwrap_or_else(|e| e.into_inner());
        if active.exiting {
            return Err("アプリを終了しています".into());
        }
        if let Some(old) = active.child.take() {
            terminate(&old);
        }
        let child = Arc::new(Mutex::new(cmd.spawn().map_err(|e| format!("scrcpy: {e}"))?));
        active.child = Some(child.clone());
        drop(active);
        thread::sleep(Duration::from_millis(400));
        let running = |child: &Mutex<Child>| {
            matches!(
                child.lock().unwrap_or_else(|e| e.into_inner()).try_wait(),
                Ok(None)
            )
        };
        if !running(&child) {
            return Err("scrcpy が終了しました。バージョンと端末の接続を確認してください".into());
        }
        thread::spawn(move || {
            while running(&child) {
                thread::sleep(Duration::from_millis(500));
            }
        });
        Ok(format!("{serial} のミラーリングを開始しました"))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recent_logcat_validates_serial_and_bounds_lines() {
        let path = Path::new("adb");
        for (lines, count) in [
            (None, "500"),
            (Some(0), "1"),
            (Some(5000), "2000"),
            (Some(37), "37"),
        ] {
            let cmd = recent_logcat_command(path, "quest:5555", lines).unwrap();
            assert_eq!(
                cmd.get_args().collect::<Vec<_>>(),
                [
                    "-s",
                    "quest:5555",
                    "logcat",
                    "-d",
                    "-v",
                    "time",
                    "-t",
                    count
                ]
            );
        }
        for bad in ["", "-d", "abc;id", "a b"] {
            assert!(recent_logcat_command(path, bad, None).is_err());
        }
    }

    #[test]
    fn recent_logcat_keeps_a_bounded_utf8_tail() {
        use std::io::Write;
        let mut file = tempfile::tempfile().unwrap();
        file.write_all(&vec![0xff; LOGCAT_LIMIT + 1]).unwrap();
        file.write_all("直近".as_bytes()).unwrap();
        let text = recent_logcat_text(file).unwrap();
        assert!(text.len() <= LOGCAT_LIMIT);
        assert!(text.ends_with("直近"));
    }

    #[test]
    fn sdcard_paths_are_bounded_and_shell_safe() {
        for path in [
            "/sdcard",
            "/sdcard/Movies",
            "/sdcard/Android/data/com.demo.vr/files",
            "/sdcard/動画 01.mp4",
            "/sdcard/clip (1).mp4",
            "/sdcard/clip [1] & !~:,+=",
            "/sdcard/a;id",
            "/sdcard/$(id)",
            "/sdcard/ clip.mp4 ",
        ] {
            assert_eq!(validate_device_sdcard_path(path).unwrap(), path);
        }
        assert_eq!(validate_device_sdcard_path("/sdcard/").unwrap(), SDCARD);
        for path in [
            "",
            "/system",
            "/data/local/tmp",
            "/sdcard2",
            "/sdcard/../etc/passwd",
            "/sdcard/./a",
            "/sdcard//a",
            "/sdcard//",
            "/sdcard/-o/a",
            &format!("/sdcard/{}", "あ".repeat(169)),
        ] {
            assert!(validate_device_sdcard_path(path).is_err(), "{path:?}");
        }
        for c in "\0\r\n\t\x7f'\\".chars() {
            assert!(validate_device_sdcard_path(&format!("/sdcard/a{c}b")).is_err());
        }
    }

    #[cfg(unix)]
    #[test]
    fn shell_test_distinguishes_false_from_adb_errors() {
        let false_message = "リンクを含むパスは使用できません";
        let check = |script| check_shell_test(Command::new("sh").args(["-c", script]), false_message);

        assert_eq!(check("exit 0"), Ok(()));
        assert_eq!(check("exit 1"), Err(false_message.into()));
        for script in [
            "echo 'adb: device offline' >&2; exit 1",
            "echo 'adb: device unauthorized' >&2; exit 1",
            "echo 'adb: no devices/emulators found'; exit 1",
            "exit 2",
        ] {
            let original = run(Command::new("sh").args(["-c", script]), 5).unwrap_err();
            assert_eq!(check(script), Err(original));
        }
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("adb");
        let original = run(&mut Command::new(&missing), 5).unwrap_err();
        assert_eq!(
            check_shell_test(&mut Command::new(missing), false_message),
            Err(original)
        );
    }

    #[test]
    fn push_checks_file_type_size_and_destination_name() {
        let dir = tempfile::tempdir().unwrap();
        assert!(push_destination(dir.path(), SDCARD).is_err());
        let path = dir.path().join("build 01.apk");
        let file = std::fs::File::create(&path).unwrap();
        assert_eq!(push_destination(&path, SDCARD).unwrap(), "/sdcard/build 01.apk");
        let unsafe_name = dir.path().join("a'b");
        std::fs::write(&unsafe_name, b"x").unwrap();
        assert!(push_destination(&unsafe_name, SDCARD).is_err());
        #[cfg(unix)]
        {
            let link = dir.path().join("alias");
            std::os::unix::fs::symlink(&path, &link).unwrap();
            assert!(push_destination(&link, SDCARD).is_err());
        }
        file.set_len(512 * 1024 * 1024 + 1).unwrap();
        assert!(push_destination(&path, SDCARD).is_err());
    }

    #[test]
    fn toybox_listing_keeps_safe_files_and_directories() {
        let entries = parse_ls_entries(
            "total 7
drwxrwx--- 2 root shell 4096 2026-05-02 09:20 .
drwxrwx--- 2 root shell 4096 2026-05-02 09:20 ..
-rw-rw---- 1 root shell  123 2026-05-02 09:20 A  clip.mp4
lrwxrwxrwx 1 root shell    7 2026-05-02 09:20 link -> /system
-rw-rw---- 1 root shell    1 2026-05-02 09:20 bad'name
-rw-rw---- 1 root shell    2 2026-05-02 09:20 clip (1).mp4
drwxrwx--- 2 root shell 4096 2026-05-02 09:20 Pictures
-rw-rw---- 1 root shell    0 2026-05-02 09:20 b.txt
drwxrwx--- 2 root shell 4096 2026-05-02 09:20 Movies",
            SDCARD,
        );
        assert_eq!(
            entries.iter().map(|e| e.name.as_str()).collect::<Vec<_>>(),
            ["Movies", "Pictures", "A  clip.mp4", "b.txt", "clip (1).mp4"]
        );
        assert!(entries[0].is_dir && entries[0].size_bytes.is_none());
        assert!(!entries[2].is_dir);
        assert_eq!(entries[2].size_bytes, Some(123));
        assert_eq!(entries[2].modified, "2026-05-02 09:20");
        assert_eq!(entries[2].path, "/sdcard/A  clip.mp4");
        assert_eq!(entries[4].path, "/sdcard/clip (1).mp4");
        let many = (0..510)
            .rev()
            .map(|i| format!("-rw-rw---- 1 root shell 0 2026-05-02 09:20 {i:03}\n"))
            .collect::<String>();
        let capped = parse_ls_entries(&many, SDCARD);
        assert_eq!(capped.len(), 500);
        assert_eq!(capped[499].name, "499");
    }

    #[test]
    fn apk_inspection_checks_path_and_tracks_rebuilds() {
        let dir = tempfile::tempdir().unwrap();
        let apk = dir.path().join("a build.APK");
        assert!(!inspect_apk(&apk).unwrap().exists);
        assert!(inspect_apk(Path::new("relative.apk")).is_err());
        assert!(inspect_apk(&apk.with_extension("exe")).is_err());
        std::fs::write(&apk, b"build").unwrap();
        let info = inspect_apk(&apk).unwrap();
        assert!(info.exists && info.modified_ms > 0);
        assert_eq!(info.size_bytes, 5);
    }

    #[cfg(unix)]
    #[test]
    fn mirror_stop_reaps_child_and_shutdown_is_final() {
        let child = Arc::new(Mutex::new(Command::new("sleep").arg("20").spawn().unwrap()));
        let state = ScrcpyState::default();
        state.0.lock().unwrap().child = Some(child.clone());
        state.stop(false);
        assert!(child.lock().unwrap().try_wait().unwrap().is_some());
        assert!(!state.0.lock().unwrap().exiting);
        state.stop(true);
        state.stop(false);
        assert!(state.0.lock().unwrap().exiting);
    }

    #[test]
    fn wireless_addresses() {
        assert_eq!(wlan_ip("default via 10.0.0.1 dev wlan0\n10.0.0.0/24 dev wlan0 proto kernel scope link src 10.0.0.5").unwrap().to_string(),"10.0.0.5");
        assert_eq!(
            wlan_ip(" inet 192.168.1.2/24 brd 192.168.1.255")
                .unwrap()
                .to_string(),
            "192.168.1.2"
        );
        for raw in [
            "dev wlan0 src 999.1.1.1",
            "dev wlan0 src 1.2.3.4;",
            "inet 127.0.0.1/8",
            "dev tun0 src 10.1.1.1",
            "default via 10.0.0.1 dev wlan0",
        ] {
            assert!(wlan_ip(raw).is_none());
        }
        for good in ["10.0.0.1:1024", "192.168.0.5:65535"] {
            assert!(validate_endpoint(good).is_ok());
        }
        for bad in [
            "host:5555",
            "10.0.0.1:1023",
            "10.0.0.1:65536",
            "10.0.0.1:+5555",
            "10.0.0.1:5555 ",
            "10.0.0.1:5555:1",
            "::1:5555",
            "256.0.0.1:5555",
        ] {
            assert!(validate_endpoint(bad).is_err());
        }
    }

    #[test]
    fn wireless_validates_wifi_address_before_restarting_adbd() {
        for address in ["inet 192.168.1.2/24", "inet 127.0.0.1/8"] {
            let mut calls = Vec::new();
            let result = enable_wireless(5555, |target, args, _| {
                let command = args.join(" ");
                calls.push((target, command.clone()));
                Ok(match command.as_str() {
                    "shell ip route" => "default via 10.0.0.1 dev eth0",
                    "shell ip addr show wlan0" => address,
                    "connect 192.168.1.2:5555" => "connected to 192.168.1.2:5555",
                    _ => "",
                }
                .to_owned())
            });
            let mut expected = vec![
                (true, "shell ip route".into()),
                (true, "shell ip addr show wlan0".into()),
            ];
            if address.contains("192.168") {
                assert_eq!(result.unwrap().endpoint, "192.168.1.2:5555");
                expected.extend([
                    (true, "tcpip 5555".into()),
                    (true, "wait-for-device".into()),
                    (false, "connect 192.168.1.2:5555".into()),
                ]);
            } else {
                assert_eq!(
                    result.err().as_deref(),
                    Some("端末の Wi-Fi 接続を確認してください")
                );
            }
            assert_eq!(calls, expected);
        }
    }

    #[test]
    fn quest_limits() {
        let mut req = QuestTuningRequest::default();
        assert!(req.properties().is_err());
        req.refresh_rate = Some(90);
        req.cpu_level = Some(0);
        req.gpu_level = Some(4);
        req.foveation_level = Some(2);
        req.texture_width = Some(1024);
        req.texture_height = Some(3072);
        assert_eq!(req.properties().unwrap().len(), 6);
        for bad in [
            QuestTuningRequest {
                refresh_rate: Some(75),
                ..req
            },
            QuestTuningRequest {
                cpu_level: Some(5),
                ..req
            },
            QuestTuningRequest {
                gpu_level: Some(5),
                ..req
            },
            QuestTuningRequest {
                foveation_level: Some(5),
                ..req
            },
            QuestTuningRequest {
                texture_height: Some(1025),
                ..req
            },
            QuestTuningRequest {
                texture_width: Some(960),
                ..req
            },
            QuestTuningRequest {
                texture_width: Some(3136),
                ..req
            },
        ] {
            assert!(bad.properties().is_err());
        }
    }

    #[test]
    fn perf_missing_and_valid() {
        let history = PresentHistory::default();
        assert_eq!(
            history.frame_interval("quest", "11111111\n0 10000000 1"),
            None
        );
        let p = parse_perf(
            "level: 0\ntemperature: 321",
            "MemTotal: 8192 kB\nMemAvailable: 2048 kB",
            None,
            history.frame_interval(
                "quest",
                "11111111\n0 10000000 1\n0 20000000 2\n0 9223372036854775807 0",
            ),
        );
        assert_eq!(
            (
                p.memory_total_mb,
                p.memory_used_mb,
                p.battery_percent,
                p.temperature_c
            ),
            (Some(8), Some(6), Some(0), Some(32.1))
        );
        assert_eq!((p.fps, p.frame_ms), (Some(100.0), Some(10.0)));
        let p = parse_perf(
            "",
            "",
            None,
            history.frame_interval("quest", "11111111\n0 0 0"),
        );
        assert!(
            p.fps.is_none()
                && p.frame_ms.is_none()
                && p.temperature_c.is_none()
                && p.battery_percent.is_none()
                && p.memory_used_mb.is_none()
                && p.memory_total_mb.is_none()
        );
    }

    #[test]
    fn perf_ignores_unchanged_surface_flinger_timestamps_per_device() {
        let history = PresentHistory::default();
        let latency = "11111111\n0 10000000 1\n0 20000000 2";
        let sample =
            |serial, latency| parse_perf("", "", None, history.frame_interval(serial, latency));
        assert_eq!(sample("quest", latency).fps, None);
        assert_eq!(sample("quest", latency).fps, None);
        let resumed = "11111111\n0 20000000 2\n0 30000000 3";
        assert_eq!(sample("other-quest", resumed).fps, None);
        assert_eq!(sample("quest", resumed).fps, Some(100.0));
    }

    #[test]
    fn perf_requires_recent_surface_flinger_observations() {
        let history = PresentHistory::default();
        let start = Instant::now();
        let sample = |secs, stamp| {
            let latency = format!("11111111\n0 {} 1\n0 {stamp} 2", stamp - 10_000_000);
            history.frame_interval_at("quest", &latency, start + Duration::from_secs(secs))
        };
        assert_eq!(sample(0, 20_000_000), None);
        assert_eq!(sample(5, 20_000_000), None);
        assert_eq!(sample(15, 30_000_000), Some(10.0));
        assert_eq!(sample(26, 40_000_000), None);
        assert_eq!(sample(27, 50_000_000), Some(10.0));
    }

    #[test]
    fn perf_prefers_latest_fresh_vrapi_fps() {
        let raw = concat!(
            "1000.000 42 73 I VrApi: FPS=90/90,Prd=30ms\n",
            "1004.125 42 73 I VrApi: FPS=72.5/90,Prd=31ms\n",
            "1005.000 42 73 I VrApi: thermal update\n",
            "1005.100 42 73 I VrApi: FPS=NaN\n",
            "1005"
        );
        let fps = vrapi_fps(raw);
        assert_eq!(fps, Some(72.5));
        let sample = parse_perf("", "", fps, Some(10.0));
        assert_eq!((sample.fps, sample.frame_ms), (fps, Some(1000.0 / 72.5)));
        assert_eq!(vrapi_fps("1000.000 42 73 I VrApi: FPS=90\n1005"), None);
    }

    #[test]
    fn mirror_arguments() {
        let mut preset = ScrcpyPreset {
            mode: "quest-right-eye".into(),
            max_fps: 60,
            bit_rate_mbps: 8,
        };
        assert_eq!(
            scrcpy_args("abc", &preset, Some("4000x2000")).unwrap(),
            [
                "--serial",
                "abc",
                "--max-fps=60",
                "--video-bit-rate=8M",
                "--crop=2000:2000:2000:0"
            ]
        );
        preset.mode = "quest-left-eye".into();
        assert_eq!(
            scrcpy_args("abc", &preset, Some("4000x2000")).unwrap()[4],
            "--crop=2000:2000:0:0"
        );
        preset.mode = "full".into();
        assert_eq!(scrcpy_args("abc", &preset, None).unwrap().len(), 4);
        assert!(scrcpy_args("-d", &preset, None).is_err());
        for bad in [
            ScrcpyPreset {
                mode: "--help".into(),
                ..preset
            },
            ScrcpyPreset {
                max_fps: 45,
                mode: "full".into(),
                ..preset
            },
            ScrcpyPreset {
                bit_rate_mbps: 21,
                ..preset
            },
        ] {
            assert!(scrcpy_args("abc", &bad, None).is_err());
        }
    }

    #[test]
    fn devices() {
        let list = parse_devices_output("* daemon started successfully *\nList of devices attached\nABC device usb:1 model:Quest_3\r\n10.0.0.1:5555 offline\nadb-x._adb-tls-connect._tcp unauthorized\n-invalid device");
        assert_eq!(list.len(), 3);
        assert_eq!(list[0].model.as_deref(), Some("Quest 3"));
        assert_eq!(list[0].connection, "USB");
        assert_eq!(list[1].connection, "Wi-Fi");
        assert_eq!(list[2].state, "unauthorized");
        assert_eq!(list[2].connection, "Wi-Fi");
    }
    #[test]
    fn telemetry() {
        assert_eq!(
            parse_battery_dumpsys(" level: 85\n temperature: 327"),
            (Some(85), Some(32.7))
        );
        assert_eq!(
            parse_battery_dumpsys("level: 101\ntemperature: ?"),
            (None, None)
        );
        assert_eq!(
            parse_wm_size("Physical size: 1200x900\nOverride size: 800x600").as_deref(),
            Some("800x600")
        );
        assert_eq!(parse_wm_size("Physical size: 0xinvalid"), None);
    }
    #[test]
    fn arguments() {
        for s in ["", "-a", "a b", "a;b", "a\nb", "a/b", "a$", "a|b", "あ"] {
            assert!(validate_serial(s).is_err());
            assert!(validate_package_name(s).is_err());
        }
        assert!(validate_serial("192.168.1.1:5555").is_ok());
        assert!(validate_package_name("com.foo_bar.XR-1").is_ok());
    }
    #[test]
    fn filters() {
        for (preset, line) in [
            ("unity", "D/Unity"),
            ("unreal", "I/UE4"),
            ("openxr", "OpenXR"),
            ("errors", "01-20 00:00 E/AndroidRuntime"),
            ("all", "ok"),
        ] {
            assert!(matches_logcat_filter(line, preset, None));
        }
        assert!(!matches_logcat_filter("D/Unity", "errors", None));
        assert!(matches_logcat_filter("Custom", "unity", Some("custom")));
    }

    #[test]
    fn error_filter_only_reads_the_log_level() {
        assert!(!matches_logcat_filter(
            "01-20 00:00:00.000 I/Media( 1): A/V sync",
            "errors",
            None
        ));
        assert!(!matches_logcat_filter("I/Media: E/ F/ A/V", "errors", None));
        assert!(!matches_logcat_filter(
            "01-20 note A/V sync",
            "errors",
            None
        ));
        for line in [
            "01-20 00:00:00.000 E/AndroidRuntime( 1): exception",
            "01-20 00:00:00.000 F/libc( 1): fatal signal",
            "01-20 00:00:00.000 A/Runtime( 1): assertion",
            "E/AndroidRuntime: exception",
        ] {
            assert!(matches_logcat_filter(line, "errors", None));
        }
    }

    #[test]
    fn unreal_filter_requires_word_boundaries_for_engine_abbreviations() {
        assert!(!matches_logcat_filter(
            "01-20 00:00:00.000 D/Job( 1): queue4 done",
            "unreal",
            None
        ));
        assert!(!matches_logcat_filter("D/Job: ue50 2ue5", "unreal", None));
        for line in [
            "I/UE4: started",
            "I/Engine: (ue5)",
            "I/UnrealEngine: started",
        ] {
            assert!(matches_logcat_filter(line, "unreal", None));
        }
    }

    #[test]
    fn unreal_filter_matches_ue_in_the_logcat_tag() {
        for line in [
            "01-20 00:00:00.000 D/UE      ( 1234): LogInit: Display: Starting Game.",
            "I/ue : Starting Game.",
        ] {
            assert!(matches_logcat_filter(line, "unreal", None), "{line}");
        }
        for line in [
            "01-20 00:00:00.000 D/Job( 1234): received ue",
            "D/Job: received D/UE: Starting Game.",
            "D/UEHelper: Starting Game.",
            "D/UE Helper: Starting Game.",
        ] {
            assert!(!matches_logcat_filter(line, "unreal", None), "{line}");
        }
    }

    #[test]
    fn recording_remote_paths_are_unique() {
        let paths: std::collections::HashSet<_> =
            (0..100).map(|_| recording_remote_path()).collect();
        assert_eq!(paths.len(), 100);
        assert!(paths
            .iter()
            .all(|path| path.starts_with("/sdcard/vr_forge_capture_") && path.ends_with(".mp4")));
    }

    #[test]
    fn direct_command_keeps_serial_and_arguments_separate() {
        let mut cmd = command(Path::new("adb"), Some("10.0.0.1:5555")).unwrap();
        cmd.args(["install", "-r", "file with spaces.apk"]);
        assert_eq!(
            cmd.get_args().collect::<Vec<_>>(),
            [
                "-s",
                "10.0.0.1:5555",
                "install",
                "-r",
                "file with spaces.apk"
            ]
        );
        assert!(command(Path::new("adb"), Some("-d")).is_err());
        let root = tempfile::tempdir().unwrap();
        assert!(has_extension(&root.path().join("test.APK"), "apk"));
        assert!(!has_extension(&root.path().join("test.apk.exe"), "apk"));
    }

    #[cfg(unix)]
    #[test]
    fn reaps_process_on_timeout_and_repeated_logcat_stop() {
        assert!(output(Command::new("sleep").arg("20"), 0, None)
            .unwrap_err()
            .contains("タイムアウト"));
        let child = Arc::new(Mutex::new(Command::new("sleep").arg("20").spawn().unwrap()));
        let state = AdbLogcatState(Mutex::new(Some(child.clone())));
        state.stop();
        state.stop();
        assert!(child.lock().unwrap().try_wait().unwrap().is_some());
    }

    #[cfg(unix)]
    #[test]
    fn recording_shutdown_reaps_the_child_and_prevents_further_commands() {
        let state = AdbRecordingState::default();
        let child = state.spawn(Command::new("sleep").arg("20")).unwrap();
        state.stop();
        state.stop();
        assert!(child.lock().unwrap().try_wait().unwrap().is_some());
        assert!(state.spawn(Command::new("sleep").arg("20")).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn recording_process_is_untracked_after_completion_and_timeout() {
        let state = AdbRecordingState::default();
        assert!(run_command(Command::new("sleep").arg("0"), 5, Some(&state)).is_ok());
        assert!(state.lock().child.is_none());
        assert!(
            run_command(Command::new("sleep").arg("20"), 0, Some(&state))
                .unwrap_err()
                .contains("タイムアウト")
        );
        assert!(state.lock().child.is_none());
    }
}

use crate::program::{find_executable, path_entries};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use std::{
    env,
    io::{BufRead, BufReader, Read, Seek},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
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
async fn worker<T: Send + 'static>(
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

fn command(path: &Path, serial: Option<&str>) -> Response<Command> {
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
fn output(
    cmd: &mut Command,
    seconds: u64,
    recording: Option<&AdbRecordingState>,
) -> Response<Vec<u8>> {
    let err = |e: std::io::Error| format!("ADB: {e}");
    let mut out = tempfile::tempfile().map_err(err)?;
    let mut errors = tempfile::tempfile().map_err(err)?;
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
    let status = status?;
    out.rewind().map_err(err)?;
    if !status.success() {
        errors.rewind().map_err(err)?;
        let mut bytes = Vec::new();
        errors
            .chain(out)
            .take(4096)
            .read_to_end(&mut bytes)
            .map_err(err)?;
        return Err(format!(
            "ADB の実行に失敗しました ({status}) {}",
            String::from_utf8_lossy(&bytes).trim()
        ));
    }
    let mut bytes = Vec::new();
    const MAX: u64 = 64 * 1024 * 1024;
    out.take(MAX + 1).read_to_end(&mut bytes).map_err(err)?;
    if bytes.len() as u64 > MAX {
        return Err("ADB の出力が大きすぎます".into());
    }
    Ok(bytes)
}

fn run(cmd: &mut Command, seconds: u64) -> Response<String> {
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

fn has_extension(p: &Path, ext: &str) -> bool {
    p.is_absolute() && p.extension().is_some_and(|e| e.eq_ignore_ascii_case(ext))
}

#[tauri::command]
pub(crate) async fn adb_install_apk(serial: String, apk_path: String) -> Response<String> {
    worker(move || {
        let p = Path::new(&apk_path);
        if !has_extension(p, "apk") || !p.is_file() {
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
pub(crate) struct AdbRecordingState(Mutex<RecordingProcess>);

#[derive(Default)]
struct RecordingProcess {
    exiting: bool,
    child: Option<Arc<Mutex<Child>>>,
}

impl AdbRecordingState {
    fn lock(&self) -> std::sync::MutexGuard<'_, RecordingProcess> {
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

#[cfg(test)]
mod tests {
    use super::*;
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

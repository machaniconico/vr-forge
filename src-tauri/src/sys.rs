use serde::Serialize;
use std::{
    env, fs,
    io::Read,
    path::{Path, PathBuf},
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OpenXrRuntime {
    status: &'static str,
    name: Option<String>,
    manifest_path: Option<String>,
    source: Option<&'static str>,
    steam_vr_detected: bool,
}

fn runtime_name(content: &str, path: &Path) -> Option<String> {
    let manifest: serde_json::Value = serde_json::from_str(content).ok()?;
    let runtime = manifest.get("runtime")?;
    let library = runtime.get("library_path")?.as_str()?.trim();
    if library.is_empty() {
        return None;
    }
    if let Some(name) = runtime
        .get("name")
        .and_then(|name| name.as_str())
        .map(str::trim)
        .filter(|name| !name.is_empty())
    {
        return Some(name.chars().take(120).collect());
    }
    let file = path.file_stem()?.to_string_lossy();
    let hint = format!("{file} {library}").to_ascii_lowercase();
    for (pattern, name) in [
        ("steam", "SteamVR"),
        ("oculus", "Meta Quest Link"),
        ("vdxr", "VDXR"),
        ("virtualdesktop", "VDXR"),
        ("monado", "Monado"),
        ("mixedreality", "Windows Mixed Reality"),
    ] {
        if hint.contains(pattern) {
            return Some(name.into());
        }
    }
    Some(if file == "active_runtime" {
        library
            .rsplit(['/', '\\'])
            .next()?
            .chars()
            .take(120)
            .collect()
    } else {
        file.chars().take(120).collect()
    })
}

fn inspect(path: &Path, source: &'static str, steam_installed: bool) -> OpenXrRuntime {
    const MAX_MANIFEST: u64 = 256 * 1024;
    let name = fs::metadata(path)
        .ok()
        .filter(|info| info.is_file() && info.len() <= MAX_MANIFEST)
        .and_then(|_| fs::File::open(path).ok())
        .and_then(|file| {
            let mut buffer = String::new();
            file.take(MAX_MANIFEST + 1)
                .read_to_string(&mut buffer)
                .ok()?;
            (buffer.len() as u64 <= MAX_MANIFEST)
                .then(|| runtime_name(buffer.trim_start_matches('\u{feff}'), path))
                .flatten()
        });
    let detected = name.is_some();
    let steam_vr_detected = steam_installed
        || name
            .as_ref()
            .is_some_and(|name| name.to_ascii_lowercase().contains("steamvr"));
    OpenXrRuntime {
        status: if detected { "available" } else { "unavailable" },
        name,
        manifest_path: Some(path.to_string_lossy().into_owned()),
        source: Some(source),
        steam_vr_detected,
    }
}

#[cfg(any(windows, test))]
fn parse_active_runtime(output: &str) -> Option<PathBuf> {
    output.lines().find_map(|line| {
        let remainder = line.trim().strip_prefix("ActiveRuntime")?.trim_start();
        let value = remainder.strip_prefix("REG_SZ")?;
        if !value.starts_with(char::is_whitespace) {
            return None;
        }
        let path = PathBuf::from(value.trim());
        path.is_absolute().then_some(path)
    })
}

#[cfg(windows)]
fn registry_runtime_unicode() -> Option<PathBuf> {
    use std::{
        ffi::{c_void, OsString},
        os::windows::ffi::OsStringExt,
        ptr::null_mut,
    };

    #[link(name = "advapi32")]
    extern "system" {
        fn RegGetValueW(
            key: *mut c_void,
            subkey: *const u16,
            value: *const u16,
            flags: u32,
            value_type: *mut u32,
            data: *mut c_void,
            bytes: *mut u32,
        ) -> i32;
    }

    let subkey: Vec<u16> = r"SOFTWARE\Khronos\OpenXR\1"
        .encode_utf16()
        .chain([0])
        .collect();
    let value: Vec<u16> = "ActiveRuntime".encode_utf16().chain([0]).collect();
    let mut buffer = vec![0u16; 32_768];
    let mut bytes = (buffer.len() * 2) as u32;
    let key = 0x8000_0002u32 as i32 as isize as *mut c_void; // HKEY_LOCAL_MACHINE
    let status = unsafe {
        RegGetValueW(
            key,
            subkey.as_ptr(),
            value.as_ptr(),
            0x0001_0002, // RRF_SUBKEY_WOW6464KEY | RRF_RT_REG_SZ
            null_mut(),
            buffer.as_mut_ptr().cast(),
            &mut bytes,
        )
    };
    if status != 0 {
        return None;
    }
    buffer.truncate(bytes as usize / 2);
    let end = buffer
        .iter()
        .position(|&unit| unit == 0)
        .unwrap_or(buffer.len());
    let path = PathBuf::from(OsString::from_wide(&buffer[..end]));
    path.is_absolute().then_some(path)
}

#[cfg(windows)]
fn system_runtime() -> Option<(PathBuf, &'static str)> {
    use std::os::windows::process::CommandExt;
    let query = || {
        let reg = PathBuf::from(env::var_os("SystemRoot")?).join("System32/reg.exe");
        let output = std::process::Command::new(reg)
            .args([
                "query",
                r"HKLM\SOFTWARE\Khronos\OpenXR\1",
                "/v",
                "ActiveRuntime",
                "/reg:64",
            ])
            .creation_flags(0x0800_0000)
            .output()
            .ok()?;
        if !output.status.success() {
            return None;
        }
        parse_active_runtime(std::str::from_utf8(&output.stdout).ok()?)
    };
    let reported = query();
    // Piped reg.exe output can use a legacy code page. Use the wide API when
    // the reported filename is missing or cannot be decoded.
    reported
        .as_ref()
        .filter(|path| path.is_file())
        .cloned()
        .or_else(registry_runtime_unicode)
        .or(reported)
        .map(|path| (path, "registry"))
}

#[cfg(target_os = "linux")]
fn system_runtime() -> Option<(PathBuf, &'static str)> {
    let config_home = env::var_os("XDG_CONFIG_HOME")
        .filter(|path| Path::new(path).is_absolute())
        .map(PathBuf::from)
        .or_else(|| env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")));
    let system_dirs = env::var_os("XDG_CONFIG_DIRS")
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| "/etc/xdg".into());
    config_home
        .into_iter()
        .chain(env::split_paths(&system_dirs))
        .filter(|dir| dir.is_absolute())
        .map(|dir| dir.join("openxr/1/active_runtime.json"))
        .find(|path| fs::symlink_metadata(path).is_ok())
        .map(|path| (path, "xdg"))
}

#[cfg(not(any(windows, target_os = "linux")))]
fn system_runtime() -> Option<(PathBuf, &'static str)> {
    None
}

fn steam_installed() -> bool {
    #[cfg(windows)]
    let roots = env::var_os("ProgramFiles(x86)")
        .into_iter()
        .chain(env::var_os("ProgramFiles"))
        .map(|path| PathBuf::from(path).join("Steam/steamapps"));
    #[cfg(not(windows))]
    let roots = env::var_os("HOME").into_iter().flat_map(|home| {
        let home = PathBuf::from(home);
        [
            home.join(".steam/steam/steamapps"),
            home.join(".local/share/Steam/steamapps"),
            home.join(".var/app/com.valvesoftware.Steam/data/Steam/steamapps"),
        ]
    });
    roots
        .into_iter()
        .any(|path| path.join("appmanifest_250820.acf").is_file())
}

#[tauri::command]
pub(crate) async fn inspect_openxr_runtime() -> Result<OpenXrRuntime, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let steam_vr_detected = steam_installed();
        env::var_os("XR_RUNTIME_JSON")
            .filter(|path| !path.is_empty())
            .map(|path| (PathBuf::from(path), "environment"))
            .or_else(system_runtime)
            .map_or(
                OpenXrRuntime {
                    status: "unavailable",
                    name: None,
                    manifest_path: None,
                    source: None,
                    steam_vr_detected,
                },
                |(path, source)| inspect(&path, source, steam_vr_detected),
            )
    })
    .await
    .map_err(|err| err.to_string())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SystemTelemetry {
    os: &'static str,
    architecture: &'static str,
    logical_cpu_count: Option<usize>,
    available_memory_bytes: Option<u64>,
    gpu_name: Option<String>,
}

#[cfg(any(target_os = "linux", test))]
fn parse_available_memory(content: &str) -> Option<u64> {
    let mut fields = content
        .lines()
        .find_map(|line| line.strip_prefix("MemAvailable:"))?
        .split_whitespace();
    let kib = fields.next()?.parse::<u64>().ok()?;
    (fields.next()? == "kB")
        .then(|| kib.checked_mul(1024))
        .flatten()
}

#[cfg(any(target_os = "linux", test))]
fn parse_gpu(content: &str) -> Option<String> {
    content.lines().find_map(|line| {
        let (_, rest) = line.split_once(' ')?;
        let (class, name) = rest.split_once(": ")?;
        let name = name.trim();
        (matches!(
            class,
            "VGA compatible controller" | "3D controller" | "Display controller"
        ) && !name.is_empty())
        .then(|| name.chars().take(180).collect())
    })
}

fn telemetry(available_memory_bytes: Option<u64>, gpu_name: Option<String>) -> SystemTelemetry {
    SystemTelemetry {
        os: env::consts::OS,
        architecture: env::consts::ARCH,
        logical_cpu_count: std::thread::available_parallelism().ok().map(usize::from),
        available_memory_bytes,
        gpu_name,
    }
}

#[cfg(target_os = "linux")]
fn system_metrics() -> SystemTelemetry {
    let memory = fs::read_to_string("/proc/meminfo")
        .ok()
        .and_then(|content| parse_available_memory(&content));
    let gpu = ["/usr/bin/lspci", "/usr/sbin/lspci", "/bin/lspci"]
        .into_iter()
        .find(|path| Path::new(path).is_file())
        .and_then(|path| {
            std::process::Command::new(path)
                .env("LC_ALL", "C")
                .output()
                .ok()
        })
        .filter(|output| output.status.success())
        .and_then(|output| parse_gpu(&String::from_utf8_lossy(&output.stdout)));
    telemetry(memory, gpu)
}

#[cfg(windows)]
fn system_metrics() -> SystemTelemetry {
    #[repr(C)]
    struct MemoryStatus {
        length: u32,
        load: u32,
        total_phys: u64,
        avail_phys: u64,
        total_page: u64,
        avail_page: u64,
        total_virtual: u64,
        avail_virtual: u64,
        avail_extended: u64,
    }
    #[repr(C)]
    struct DisplayDevice {
        length: u32,
        device_name: [u16; 32],
        device_string: [u16; 128],
        flags: u32,
        id: [u16; 128],
        key: [u16; 128],
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GlobalMemoryStatusEx(status: *mut MemoryStatus) -> i32;
    }
    #[link(name = "user32")]
    extern "system" {
        fn EnumDisplayDevicesW(
            device: *const u16,
            index: u32,
            output: *mut DisplayDevice,
            flags: u32,
        ) -> i32;
    }
    // Both APIs take a zeroed C structure with the size set before the call.
    let mut status: MemoryStatus = unsafe { std::mem::zeroed() };
    status.length = std::mem::size_of::<MemoryStatus>() as u32;
    let memory = (unsafe { GlobalMemoryStatusEx(&mut status) } != 0).then_some(status.avail_phys);
    let mut gpu = None;
    for index in 0..32 {
        let mut device: DisplayDevice = unsafe { std::mem::zeroed() };
        device.length = std::mem::size_of::<DisplayDevice>() as u32;
        if unsafe { EnumDisplayDevicesW(std::ptr::null(), index, &mut device, 0) } == 0 {
            break;
        }
        // Skip mirroring drivers and prefer the primary display adapter.
        if device.flags & 8 != 0 {
            continue;
        }
        let length = device
            .device_string
            .iter()
            .position(|&unit| unit == 0)
            .unwrap_or(device.device_string.len());
        let name = String::from_utf16_lossy(&device.device_string[..length]);
        if !name.trim().is_empty() && (gpu.is_none() || device.flags & 4 != 0) {
            gpu = Some(name);
        }
    }
    telemetry(memory, gpu)
}

#[cfg(not(any(windows, target_os = "linux")))]
fn system_metrics() -> SystemTelemetry {
    telemetry(None, None)
}

#[tauri::command]
pub(crate) async fn get_system_telemetry() -> Result<SystemTelemetry, String> {
    tauri::async_runtime::spawn_blocking(system_metrics)
        .await
        .map_err(|err| err.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_missing_gpu_as_unavailable_not_error() {
        assert_eq!(parse_gpu("00:00.0 Host bridge: Example"), None);
        assert_eq!(
            parse_gpu("01:00.0 VGA compatible controller: Example GPU"),
            Some("Example GPU".into())
        );
        assert_eq!(telemetry(None, None).gpu_name, None);
        assert_eq!(
            parse_available_memory("MemTotal: 4096 kB\nMemAvailable: 2048 kB"),
            Some(2 * 1024 * 1024)
        );
    }

    #[test]
    fn reads_active_openxr_runtime_from_fixture() {
        let root = tempfile::tempdir().unwrap();
        let manifest = root.path().join("active_runtime.json");
        fs::write(
            &manifest,
            r#"{"runtime":{"library_path":"libopenxr_steamvr.so"}}"#,
        )
        .unwrap();
        let info = inspect(&manifest, "xdg", false);
        assert_eq!(info.status, "available");
        assert_eq!(info.name.as_deref(), Some("SteamVR"));
        assert!(info.steam_vr_detected);
        assert_eq!(
            inspect(&root.path().join("missing.json"), "xdg", false).status,
            "unavailable"
        );
        let registry = format!("    ActiveRuntime    REG_SZ    {}", manifest.display());
        assert_eq!(parse_active_runtime(&registry), Some(manifest));
    }
}

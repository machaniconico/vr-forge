use crate::{
    adb,
    program::{find_executable, path_entries},
};
use serde::Serialize;
use std::{
    collections::BTreeSet,
    env,
    fs::{self, File},
    io::{self, BufReader, Read, Seek, SeekFrom},
    path::{Path, PathBuf},
};

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ApkInspectionReport {
    file_name: String,
    file_size_bytes: u64,
    uncompressed_size_bytes: u64,
    entry_count: usize,
    abis: Vec<String>,
    has_arm64: bool,
    has_arm32: bool,
    detected_engines: Vec<String>,
    has_open_xr_loader: bool,
    has_manifest: bool,
    categories: ApkCategoryBreakdown,
    largest_entries: Vec<ApkEntrySummary>,
    badging: Option<ApkBadgingInfo>,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct ApkCategoryBreakdown {
    native_libs_bytes: u64,
    assets_and_res_bytes: u64,
    dex_bytes: u64,
    other_bytes: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ApkEntrySummary {
    path: String,
    compressed_bytes: u64,
    uncompressed_bytes: u64,
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct ApkBadgingInfo {
    package_name: String,
    version_name: Option<String>,
    min_sdk_version: Option<String>,
    target_sdk_version: Option<String>,
    permissions: Vec<String>,
}

fn parse_badging(text: &str) -> Option<ApkBadgingInfo> {
    fn value(line: &str, key: &str) -> Option<String> {
        Some(line.split_once(key)?.1.split_once('\'')?.0.to_owned())
    }
    let mut info = ApkBadgingInfo::default();
    let mut permissions = BTreeSet::new();
    for line in text.lines().map(str::trim) {
        match line.split_once(':') {
            Some(("package", fields)) => {
                info.package_name = value(fields, "name='")?;
                info.version_name = value(fields, "versionName='");
            }
            Some(("sdkVersion", fields)) => info.min_sdk_version = value(fields, "'"),
            Some(("targetSdkVersion", fields)) => info.target_sdk_version = value(fields, "'"),
            Some(("uses-permission" | "uses-permission-sdk-23", fields)) => {
                if let Some(name) = value(fields, "name='") {
                    permissions.insert(name);
                }
            }
            _ => {}
        }
    }
    info.permissions = permissions.into_iter().collect();
    (!info.package_name.is_empty()).then_some(info)
}

fn badging(path: &Path) -> Option<ApkBadgingInfo> {
    let mut paths = path_entries();
    paths.retain(|p| p.is_absolute());
    for root in ["ANDROID_HOME", "ANDROID_SDK_ROOT"]
        .into_iter()
        .filter_map(env::var_os)
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
    {
        if let Ok(entries) = fs::read_dir(root.join("build-tools")) {
            let mut versions: Vec<_> = entries.flatten().map(|e| e.path()).collect();
            versions.sort_unstable();
            paths.extend(versions.into_iter().rev());
        }
    }
    let mut cmd = adb::command(&find_executable(&paths, "aapt2")?, None).ok()?;
    parse_badging(&adb::run(cmd.args(["dump", "badging"]).arg(path), 10).ok()?)
}

// Offsets below refer only to fixed-size headers read in full.
fn short(buf: &[u8], i: usize) -> usize {
    u16::from_le_bytes([buf[i], buf[i + 1]]) as usize
}
fn long(buf: &[u8], i: usize) -> u64 {
    u32::from_le_bytes([buf[i], buf[i + 1], buf[i + 2], buf[i + 3]]) as u64
}
const INVALID: &str = "APK の ZIP 構造が不正です";
const LIMIT: u64 = 4 * 1024 * 1024 * 1024;
const MAX_ABIS: usize = 32;
const MAX_ABI_NAME_BYTES: usize = 64;

fn directory(file: &mut File, size: u64) -> Result<(u64, u64, usize), String> {
    let mut tail = vec![0; size.min(22 + u16::MAX as u64) as usize];
    file.seek(SeekFrom::End(-(tail.len() as i64)))
        .and_then(|_| file.read_exact(&mut tail))
        .map_err(|e| e.to_string())?;
    let i = (0..tail.len().saturating_sub(21))
        .rev()
        .find(|&i| {
            long(&tail, i) == 0x06054b50
                && i + 22 + short(&tail, i + 20) == tail.len()
                && long(&tail, i + 16) + long(&tail, i + 12) == size - (tail.len() - i) as u64
        })
        .ok_or(INVALID)?;
    let end = &tail[i..];
    let (count, len, start) = (short(end, 10), long(end, 12), long(end, 16));
    // Classic ZIP has a tighter count bound than the application limit.
    if count == 0
        || count > 100_000
        || count == u16::MAX as usize
        || [start, len].contains(&(u32::MAX as u64))
        || long(end, 4) != 0
        || short(end, 8) != count
        || len < count as u64 * 46
    {
        return Err(INVALID.into());
    }
    Ok((start, len, count))
}

fn inspect(path: &Path) -> Result<ApkInspectionReport, String> {
    if !adb::has_extension(path, "apk")
        || !path
            .symlink_metadata()
            .is_ok_and(|m| m.is_file() && m.len() <= LIMIT)
    {
        return Err("4 GiB 以下の通常の APK ファイルを選択してください".into());
    }
    let mut file = File::open(path).map_err(|e| e.to_string())?;
    let meta = file.metadata().map_err(|e| e.to_string())?;
    let size = meta.len();
    if !meta.is_file() || size > LIMIT {
        return Err(INVALID.into());
    }
    let (start, len, count) = directory(&mut file, size)?;
    file.seek(SeekFrom::Start(start))
        .map_err(|e| e.to_string())?;
    let mut input = BufReader::new(file.take(len));
    let mut report = ApkInspectionReport {
        file_name: path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned(),
        file_size_bytes: size,
        entry_count: count,
        ..Default::default()
    };
    let mut abis = BTreeSet::new();
    let mut engines = BTreeSet::new();
    let mut remaining = len;
    let mut headers = Vec::with_capacity(count);
    for _ in 0..count {
        let mut h = [0; 46];
        input.read_exact(&mut h).map_err(|_| INVALID)?;
        let (packed, raw, offset) = (long(&h, 20), long(&h, 24), long(&h, 42));
        let name_len = short(&h, 28);
        let skip = short(&h, 30) + short(&h, 32);
        remaining = remaining
            .checked_sub((46 + name_len + skip) as u64)
            .ok_or(INVALID)?;
        headers.push((offset, name_len, packed));
        if long(&h, 0) != 0x02014b50
            || short(&h, 34) != 0
            || name_len == 0
            || name_len > 4096
            || [packed, raw, offset].contains(&(u32::MAX as u64))
            || offset + 30 + name_len as u64 + packed > start
        {
            return Err(INVALID.into());
        }
        let mut name = vec![0; name_len];
        input.read_exact(&mut name).map_err(|_| INVALID)?;
        let path = String::from_utf8(name).map_err(|_| INVALID)?;
        if io::copy(&mut input.by_ref().take(skip as u64), &mut io::sink()).map_err(|_| INVALID)?
            != skip as u64
        {
            return Err(INVALID.into());
        }
        report.uncompressed_size_bytes += raw;
        report.has_manifest |= path == "AndroidManifest.xml";
        let categories = &mut report.categories;
        if let Some((abi, lib)) = path
            .strip_prefix("lib/")
            .and_then(|s| s.split_once('/'))
            .filter(|(abi, lib)| !abi.is_empty() && !lib.contains('/') && lib.ends_with(".so"))
        {
            if abi.len() > MAX_ABI_NAME_BYTES || (abis.len() == MAX_ABIS && !abis.contains(abi)) {
                return Err("APK の ABI は最大 32 件、名前は各 64 バイト以内です".into());
            }
            categories.native_libs_bytes += packed;
            abis.insert(abi.to_owned());
            let engine = match lib {
                "libunity.so" | "libil2cpp.so" => Some("Unity"),
                "libUnreal.so" | "libUE4.so" => Some("Unreal Engine"),
                "libgodot_android.so" => Some("Godot"),
                "libopenxr_loader.so" => Some("OpenXR Loader"),
                _ => None,
            };
            if let Some(name) = engine {
                engines.insert(name);
            }
        } else if path.starts_with("assets/") || path.starts_with("res/") {
            categories.assets_and_res_bytes += packed;
        } else if path.ends_with(".dex") {
            categories.dex_bytes += packed;
        } else {
            categories.other_bytes += packed;
        }
        let top = &mut report.largest_entries;
        let pos = top.partition_point(|e| e.compressed_bytes >= packed);
        if pos < 15 {
            top.insert(
                pos,
                ApkEntrySummary {
                    path,
                    compressed_bytes: packed,
                    uncompressed_bytes: raw,
                },
            );
            top.truncate(15);
        }
    }
    if remaining != 0 {
        return Err(INVALID.into());
    }
    // Walk local headers in file order, skipping all payloads, including compressed data.
    // A local extra field may include zipalign padding absent from the directory.
    let mut file = input.into_inner().into_inner();
    headers.sort_unstable();
    let mut previous_end = 0;
    for (offset, name_len, packed) in headers {
        if offset < previous_end {
            return Err(INVALID.into());
        }
        let mut local = [0; 30];
        file.seek(SeekFrom::Start(offset))
            .and_then(|_| file.read_exact(&mut local))
            .map_err(|_| INVALID)?;
        previous_end = offset + 30 + name_len as u64 + short(&local, 28) as u64 + packed;
        if long(&local, 0) != 0x04034b50
            || short(&local, 26) != name_len
            || previous_end > start
            || [long(&local, 18), long(&local, 22)].contains(&(u32::MAX as u64))
        {
            return Err(INVALID.into());
        }
    }
    report.has_arm64 = abis.contains("arm64-v8a");
    report.has_arm32 = abis.contains("armeabi-v7a") || abis.contains("armeabi");
    report.abis = abis.into_iter().collect();
    report.has_open_xr_loader = engines.contains("OpenXR Loader");
    report.detected_engines = engines.into_iter().map(String::from).collect();
    Ok(report)
}

#[tauri::command]
pub(crate) async fn inspect_apk_archive(apk_path: String) -> Result<ApkInspectionReport, String> {
    adb::worker(move || {
        let path = Path::new(&apk_path);
        let mut report = inspect(path)?;
        if report.has_manifest {
            report.badging = badging(path);
        }
        Ok(report)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn archive(extra: &[&str]) -> Vec<u8> {
        let mut local = Vec::new();
        let mut central = Vec::new();
        let names = [
            "AndroidManifest.xml",
            "classes.dex",
            "lib/arm64-v8a/libunity.so",
            "lib/arm64-v8a/libopenxr_loader.so",
            "assets/big.bin",
        ];
        let count = (names.len() + extra.len()) as u16;
        for (i, name) in names.iter().chain(extra).enumerate() {
            let size = (i % 5) as u32 + 1;
            // CRC32 of 1..5 zero bytes, stored without compression.
            let crc = [
                0xd202ef8du32,
                0x41d912ff,
                0xff41d912,
                0x2144df1c,
                0xc622f71d,
            ][i % 5];
            let mut fields = [0; 26];
            fields[0] = 20;
            fields[8] = 33;
            fields[10..14].copy_from_slice(&crc.to_le_bytes());
            fields[14..18].copy_from_slice(&size.to_le_bytes());
            fields[18..22].copy_from_slice(&size.to_le_bytes());
            fields[22] = name.len() as u8;
            central.extend(b"PK\x01\x02\x14\x00");
            central.extend(fields);
            central.extend([0; 10]);
            central.extend((local.len() as u32).to_le_bytes());
            central.extend(name.bytes());
            local.extend(b"PK\x03\x04");
            local.extend(fields);
            local.extend(name.bytes());
            local.extend(vec![0; size as usize]);
        }
        let start = local.len() as u32;
        let len = central.len() as u32;
        local.extend(central);
        local.extend(b"PK\x05\x06\0\0\0\0");
        local.extend(count.to_le_bytes());
        local.extend(count.to_le_bytes());
        local.extend(len.to_le_bytes());
        local.extend(start.to_le_bytes());
        local.extend([0; 2]);
        local
    }

    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let dir = env::temp_dir().join(format!(
                "vr-forge-apk-{}-{:?}",
                std::process::id(),
                std::thread::current().id()
            ));
            fs::create_dir(&dir).unwrap();
            Self(dir)
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn summarizes_archive() {
        let dir = Fixture::new();
        let apk = dir.0.join("a build.APK");
        fs::write(&apk, archive(&[])).unwrap();
        let r = inspect(&apk).unwrap();
        assert_eq!(r.abis, ["arm64-v8a"]);
        assert!(r.has_arm64 && !r.has_arm32 && r.has_open_xr_loader && r.has_manifest);
        assert_eq!(r.detected_engines, ["OpenXR Loader", "Unity"]);
        assert_eq!((r.entry_count, r.uncompressed_size_bytes), (5, 15));
        let c = r.categories;
        assert_eq!(
            (
                c.native_libs_bytes,
                c.assets_and_res_bytes,
                c.dex_bytes,
                c.other_bytes
            ),
            (7, 5, 2, 1)
        );
        assert_eq!(r.largest_entries[0].path, "assets/big.bin");
        assert_eq!(
            r.largest_entries
                .iter()
                .map(|e| e.compressed_bytes)
                .collect::<Vec<_>>(),
            [5, 4, 3, 2, 1]
        );
    }

    #[test]
    fn keeps_only_largest_entries_and_handles_zip_comments() {
        let dir = Fixture::new();
        let apk = dir.0.join("many.apk");
        let mut zip = archive(&[
            "lib/armeabi-v7a/libUE4.so",
            "lib/x86/libUnreal.so",
            "lib/arm64-v8a/libil2cpp.so",
            "lib/x86/libgodot_android.so",
            "res/a",
            "res/b",
            "res/c",
            "res/d",
            "res/e",
            "res/f",
            "res/g",
            "res/h",
            "res/i",
            "res/j",
            "res/k",
        ]);
        let n = zip.len();
        zip[n - 2] = 24;
        zip.extend(b"PK\x05\x06");
        zip.extend([0; 20]);
        fs::write(&apk, zip).unwrap();
        let r = inspect(&apk).unwrap();
        assert_eq!(r.entry_count, 20);
        assert!(r.has_arm32);
        assert_eq!(r.abis, ["arm64-v8a", "armeabi-v7a", "x86"]);
        assert_eq!(
            r.detected_engines,
            ["Godot", "OpenXR Loader", "Unity", "Unreal Engine"]
        );
        assert_eq!(r.largest_entries.len(), 15);
        assert_eq!(r.largest_entries[14].compressed_bytes, 2);
    }

    #[test]
    fn enforces_abi_count_and_utf8_byte_limits() {
        let dir = Fixture::new();
        let apk = dir.0.join("abis.apk");
        let max_name = format!("lib/{}/libtest.so", "é".repeat(32));
        let names: Vec<_> = (0..30).map(|i| format!("lib/abi{i}/libtest.so")).collect();
        let mut entries: Vec<_> = names.iter().map(String::as_str).collect();
        entries.extend([max_name.as_str(), "lib/arm64-v8a/libextra.so"]);
        fs::write(&apk, archive(&entries)).unwrap();
        assert_eq!(inspect(&apk).unwrap().abis.len(), 32);

        entries.push("lib/extra/libtest.so");
        fs::write(&apk, archive(&entries)).unwrap();
        assert!(inspect(&apk).is_err());

        let long_name = format!("lib/{}a/libtest.so", "é".repeat(32));
        fs::write(&apk, archive(&[&long_name])).unwrap();
        assert!(inspect(&apk).is_err());
    }

    #[test]
    fn rejects_invalid_files() {
        let dir = Fixture::new();
        let apk = dir.0.join("demo.apk");
        let zip = archive(&[]);
        let end = zip.len() - 22;
        let start = long(&zip[end..], 16) as usize;
        fs::write(apk.with_extension("zip"), &zip).unwrap();
        assert!(inspect(&apk.with_extension("zip")).is_err());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(apk.with_extension("zip"), dir.0.join("link.apk")).unwrap();
            assert!(inspect(&dir.0.join("link.apk")).is_err());
        }
        fs::write(&apk, &zip[..end]).unwrap();
        assert!(inspect(&apk).is_err());
        for (offset, bytes) in [
            (0, [0; 4]),
            (start, [0; 4]),
            (start + 24, [255; 4]),
            (end + 8, [255; 4]),
            (end + 8, [6, 0, 6, 0]),
            (end + 16, [255; 4]),
        ] {
            let mut broken = zip.clone();
            broken[offset..offset + 4].copy_from_slice(&bytes);
            fs::write(&apk, broken).unwrap();
            assert!(inspect(&apk).is_err());
        }
        File::create(&apk).unwrap().set_len(LIMIT + 1).unwrap();
        assert!(inspect(&apk).is_err());
    }

    #[test]
    fn reads_badging() {
        let info = parse_badging(
            "package: name='test.xr' versionCode='1' versionName='1.2'
sdkVersion:'29'
targetSdkVersion:'34'
uses-permission: name='android.permission.CAMERA'
uses-permission-sdk-23: name='android.permission.INTERNET'",
        )
        .unwrap();
        assert_eq!(info.package_name, "test.xr");
        assert_eq!(info.version_name.as_deref(), Some("1.2"));
        assert_eq!(info.min_sdk_version.as_deref(), Some("29"));
        assert_eq!(info.target_sdk_version.as_deref(), Some("34"));
        assert_eq!(
            info.permissions,
            ["android.permission.CAMERA", "android.permission.INTERNET"]
        );
        assert!(parse_badging("error").is_none());
    }
}

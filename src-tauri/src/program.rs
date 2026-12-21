use std::{
    env, fs,
    path::{Path, PathBuf},
};
fn executable(path: &Path) -> bool {
    fs::metadata(path).is_ok_and(|metadata| {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            metadata.is_file() && metadata.permissions().mode() & 0o111 != 0
        }
        #[cfg(not(unix))]
        metadata.is_file()
    })
}

pub(crate) fn find_executable(paths: &[PathBuf], name: &str) -> Option<PathBuf> {
    #[cfg(windows)]
    let name = format!("{name}.exe");
    paths
        .iter()
        .filter_map(|dir| {
            let candidate = dir.join(&name);
            // Keep the launch path so argv[0]-sensitive shims still work.
            executable(&candidate)
                .then(|| std::path::absolute(candidate).ok())
                .flatten()
        })
        .next()
}

pub(crate) fn path_entries() -> Vec<PathBuf> {
    env::var_os("PATH")
        .map(|value| env::split_paths(&value).collect())
        .unwrap_or_default()
}

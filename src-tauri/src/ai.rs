use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    env,
    ffi::OsString,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        mpsc, Arc, Mutex,
    },
    thread,
    time::{Duration, Instant},
};
use url::Url;

const MAX_BYTES: usize = 128 * 1024;
const LIST_TIMEOUT: Duration = Duration::from_secs(5);
const CHAT_TIMEOUT: Duration = Duration::from_secs(60);
const CHAT_CANCELED: &str = "AI チャットを中断しました";

#[derive(Default)]
pub(crate) struct ChatState(Arc<Mutex<Option<ActiveChat>>>);

struct ActiveChat {
    id: Option<u64>,
    canceled: Arc<AtomicBool>,
}

struct ChatGuard(Arc<Mutex<Option<ActiveChat>>>);

impl Drop for ChatGuard {
    fn drop(&mut self) {
        if let Ok(mut active) = self.0.lock() {
            *active = None;
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub(crate) enum AiProviderKind {
    LocalOpenAi,
    CodexCli,
    ClaudeCli,
    GeminiCli,
    GrokCli,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiProviderStatus {
    kind: AiProviderKind,
    available: bool,
    executable: Option<PathBuf>,
    ollama_path: Option<PathBuf>,
    gemini_script_path: Option<PathBuf>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Role {
    System,
    User,
    Assistant,
}

#[derive(Deserialize, Serialize)]
struct Message {
    role: Role,
    content: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AiChatRequest {
    provider: AiProviderKind,
    base_url: Option<String>,
    model: Option<String>,
    messages: Vec<Message>,
}

#[derive(Serialize)]
pub(crate) struct AiChatResponse {
    provider: AiProviderKind,
    model: Option<String>,
    content: String,
}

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

fn find_executable(paths: &[PathBuf], name: &str) -> Option<PathBuf> {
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

fn path_entries() -> Vec<PathBuf> {
    env::var_os("PATH")
        .map(|value| env::split_paths(&value).collect())
        .unwrap_or_default()
}

fn detect(paths: &[PathBuf], home: Option<&Path>) -> Vec<AiProviderStatus> {
    use AiProviderKind::*;
    let ollama = find_executable(paths, "ollama");
    let script = home
        .map(|root| root.join("gemini-api/gemini_api.py"))
        .filter(|path| path.is_file());
    [
        (LocalOpenAi, ""),
        (CodexCli, "codex"),
        (ClaudeCli, "claude"),
        (GeminiCli, "gemini"),
        (GrokCli, "grok"),
    ]
    .into_iter()
    .map(|(kind, program)| {
        let executable = if kind == LocalOpenAi {
            ollama.clone()
        } else {
            find_executable(paths, program)
        };
        AiProviderStatus {
            kind,
            available: kind == LocalOpenAi
                || executable.is_some()
                || (kind == GeminiCli && script.is_some()),
            executable,
            ollama_path: (kind == LocalOpenAi).then(|| ollama.clone()).flatten(),
            gemini_script_path: (kind == GeminiCli).then(|| script.clone()).flatten(),
        }
    })
    .collect()
}

#[tauri::command]
pub(crate) fn ai_detect_providers() -> Vec<AiProviderStatus> {
    #[allow(deprecated)]
    let home = env::home_dir();
    detect(&path_entries(), home.as_deref())
}

fn validate_url(input: &str) -> Result<Url, String> {
    let trimmed = input.trim();
    if !trimmed.split_once("://").is_some_and(|(scheme, _)| {
        scheme.eq_ignore_ascii_case("http") || scheme.eq_ignore_ascii_case("https")
    }) || trimmed.contains('\\')
    {
        return Err("有効な HTTP(S) URL を指定してください".into());
    }
    let url = Url::parse(trimmed).map_err(|_| "有効な HTTP(S) URL を指定してください")?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || input.chars().any(char::is_control)
    {
        return Err(
            "認証情報、クエリ、フラグメントを含まない HTTP(S) URL を指定してください".into(),
        );
    }
    Ok(url)
}

fn endpoint(base: &Url, suffix: &str) -> Url {
    let mut url = base.clone();
    {
        let mut segments = url.path_segments_mut().expect("validated HTTP(S) URL");
        if suffix == "api/tags" {
            segments.clear();
        } else {
            segments.pop_if_empty();
        }
        segments.extend(suffix.split('/'));
    }
    url
}

fn http_agent() -> ureq::Agent {
    ureq::AgentBuilder::new().redirects(0).build()
}

fn response_json(response: ureq::Response) -> Result<Value, String> {
    if !(200..300).contains(&response.status()) {
        return Err(format!(
            "AI サーバーが HTTP {} を返しました",
            response.status()
        ));
    }
    let mut bytes = Vec::new();
    response
        .into_reader()
        .take((MAX_BYTES + 1) as u64)
        .read_to_end(&mut bytes)
        .map_err(|err| format!("AI 応答を読み込めません: {err}"))?;
    if bytes.len() > MAX_BYTES {
        return Err("AI 応答が 128 KiB を超えました".into());
    }
    serde_json::from_slice(&bytes).map_err(|err| format!("AI 応答の JSON が無効です: {err}"))
}

fn parse_models(value: &Value, key: &str, field: &str) -> Result<Vec<String>, String> {
    let entries = value[key].as_array().ok_or("モデル一覧の形式が無効です")?;
    Ok(entries
        .iter()
        .filter_map(|entry| {
            entry[field].as_str().or_else(|| {
                if field == "name" {
                    entry["model"].as_str()
                } else {
                    None
                }
            })
        })
        .filter(|name| !name.trim().is_empty())
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .map(str::to_owned)
        .collect())
}

fn list_models(base: &Url, deadline: Instant) -> Result<Vec<String>, String> {
    let agent = http_agent();
    let fetch = |suffix| -> Result<Value, String> {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err("モデル一覧の取得がタイムアウトしました".into());
        }
        let response = agent
            .get(endpoint(base, suffix).as_str())
            .timeout(remaining)
            .call()
            .map_err(|err| format!("モデル一覧を取得できません: {err}"))?;
        response_json(response)
    };
    fetch("models")
        .and_then(|value| parse_models(&value, "data", "id"))
        .or_else(|openai| {
            fetch("api/tags")
                .and_then(|value| parse_models(&value, "models", "name"))
                .map_err(|ollama| format!("OpenAI: {openai} / Ollama: {ollama}"))
        })
}

#[tauri::command]
pub(crate) async fn ai_list_local_models(base_url: String) -> Result<Vec<String>, String> {
    let base = validate_url(&base_url)?;
    let deadline = Instant::now() + LIST_TIMEOUT;
    let worker = tauri::async_runtime::spawn_blocking(move || list_models(&base, deadline));
    // The system resolver can block past ureq's deadline; still bound the IPC reply.
    tokio::time::timeout_at(deadline.into(), worker)
        .await
        .map_err(|_| "モデル一覧の取得がタイムアウトしました")?
        .map_err(|err| err.to_string())?
}

fn parse_openai_response(value: &Value) -> Result<&str, String> {
    value
        .pointer("/choices/0/message/content")
        .and_then(Value::as_str)
        .filter(|text| !text.trim().is_empty())
        .ok_or_else(|| "AI 応答に本文がありません".into())
}

fn cli_args(
    kind: AiProviderKind,
    model: Option<&str>,
    prompt_path: &Path,
    gemini_script: Option<&Path>,
) -> Vec<OsString> {
    use AiProviderKind::*;
    let common: &[&str] = match kind {
        CodexCli => &[
            "--ask-for-approval",
            "never",
            "exec",
            "--sandbox",
            "read-only",
            "--skip-git-repo-check",
            "--ephemeral",
            "--ignore-user-config",
            "--ignore-rules",
            "--json",
        ],
        ClaudeCli => &[
            "--print",
            "--tools",
            "",
            "--strict-mcp-config",
            "--mcp-config",
            "{\"mcpServers\":{}}",
            "--setting-sources",
            "",
            "--disable-slash-commands",
            "--no-session-persistence",
            "--output-format",
            "text",
        ],
        GeminiCli if gemini_script.is_some() => &["--no-artifact", "--no-auto-attach"],
        GeminiCli => &[
            "--approval-mode",
            "plan",
            "--extensions",
            "none",
            "--allowed-mcp-server-names",
            "vr-forge-no-mcp",
            "--output-format",
            "text",
        ],
        GrokCli => &[
            "--permission-mode",
            "plan",
            "--tools",
            "read_file",
            "--deny",
            "MCPTool",
            "--disable-web-search",
            "--no-subagents",
            "--no-memory",
            "--output-format",
            "plain",
        ],
        LocalOpenAi => unreachable!("local provider uses HTTP"),
    };
    let mut args: Vec<OsString> = gemini_script
        .into_iter()
        .map(|path| path.as_os_str().to_owned())
        .chain(common.iter().map(OsString::from))
        .collect();
    if let Some(model) = model {
        // A single flag token keeps the value out of option parsing.
        args.push(format!("--model={model}").into());
    }
    match kind {
        CodexCli => args.push("-".into()),
        GeminiCli if gemini_script.is_none() => {
            args.extend([
                OsString::from("--policy"),
                prompt_path.with_file_name("no-tools.toml").into_os_string(),
                OsString::from("--prompt"),
                OsString::from("Answer the conversation provided on stdin."),
            ]);
        }
        GrokCli => args.extend([
            OsString::from("--prompt-file"),
            prompt_path.as_os_str().to_owned(),
        ]),
        _ => {}
    }
    args
}

fn capture_pipe(
    mut pipe: impl Read + Send + 'static,
    total: Arc<AtomicUsize>,
    sender: mpsc::Sender<Result<Vec<u8>, String>>,
) {
    thread::spawn(move || {
        let result = (|| {
            let mut output = Vec::new();
            let mut chunk = [0; 4096];
            loop {
                let size = pipe.read(&mut chunk).map_err(|err| err.to_string())?;
                if size == 0 {
                    return Ok(output);
                }
                let previous = total.fetch_add(size, Ordering::Relaxed);
                if previous + size > MAX_BYTES {
                    return Err("CLI 出力が 128 KiB を超えました".into());
                }
                output.extend_from_slice(&chunk[..size]);
            }
        })();
        let _ = sender.send(result);
    });
}

fn terminate(child: &mut Child) {
    #[cfg(unix)]
    // The child is placed in its own process group before exec.
    unsafe {
        libc::kill(-(child.id() as i32), libc::SIGKILL);
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(windows)]
mod windows_job {
    use std::{ffi::c_void, os::windows::io::AsRawHandle, process::Child, ptr::null_mut};

    #[repr(C)]
    struct BasicLimits {
        process_time: i64,
        job_time: i64,
        flags: u32,
        min_working_set: usize,
        max_working_set: usize,
        active_process_limit: u32,
        affinity: usize,
        priority: u32,
        scheduling: u32,
    }

    #[repr(C)]
    struct ExtendedLimits {
        basic: BasicLimits,
        io: [u64; 6],
        process_memory_limit: usize,
        job_memory_limit: usize,
        peak_process_memory: usize,
        peak_job_memory: usize,
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateJobObjectW(attributes: *mut c_void, name: *const u16) -> *mut c_void;
        fn SetInformationJobObject(
            job: *mut c_void,
            class: i32,
            info: *const c_void,
            size: u32,
        ) -> i32;
        fn AssignProcessToJobObject(job: *mut c_void, process: *mut c_void) -> i32;
        fn CloseHandle(handle: *mut c_void) -> i32;
    }

    pub(super) struct Job(*mut c_void);

    impl Job {
        pub(super) fn assign(child: &Child) -> Option<Self> {
            let job = unsafe { CreateJobObjectW(null_mut(), std::ptr::null()) };
            if job.is_null() {
                return None;
            }
            let job = Self(job);
            let mut limits: ExtendedLimits = unsafe { std::mem::zeroed() };
            limits.basic.flags = 0x2000; // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            unsafe {
                if SetInformationJobObject(
                    job.0,
                    9,
                    (&limits as *const ExtendedLimits).cast(),
                    std::mem::size_of::<ExtendedLimits>() as u32,
                ) == 0
                    || AssignProcessToJobObject(job.0, child.as_raw_handle()) == 0
                {
                    return None;
                }
            }
            Some(job)
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
}

fn run_cli(
    command: &mut Command,
    timeout: Duration,
    canceled: &AtomicBool,
) -> Result<String, String> {
    if canceled.load(Ordering::Acquire) {
        return Err(CHAT_CANCELED.into());
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
    let mut child = command
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|err| format!("CLI を起動できません: {err}"))?;
    #[cfg(windows)]
    let job = windows_job::Job::assign(&child);
    let (sender, receiver) = mpsc::channel();
    let total = Arc::new(AtomicUsize::new(0));
    capture_pipe(child.stdout.take().unwrap(), total.clone(), sender.clone());
    // Drain stderr without displaying authentication diagnostics or prompt echoes.
    let (err_sender, err_receiver) = mpsc::channel();
    capture_pipe(child.stderr.take().unwrap(), total, err_sender);
    let deadline = Instant::now() + timeout;
    let result = (|| {
        let mut output = None;
        let mut error_done = false;
        loop {
            if canceled.load(Ordering::Acquire) {
                return Err(CHAT_CANCELED.into());
            }
            if let Ok(result) = receiver.try_recv() {
                output = Some(result?);
            }
            if let Ok(result) = err_receiver.try_recv() {
                result?;
                error_done = true;
            }
            if output.is_some() && error_done {
                if let Some(status) = child.try_wait().map_err(|err| err.to_string())? {
                    if !status.success() {
                        return Err(format!("CLI が終了しました ({status})。認証状態と CLI の対応バージョンを確認してください"));
                    }
                    return String::from_utf8(output.unwrap())
                        .map_err(|_| "CLI の出力が UTF-8 ではありません".into());
                }
            }
            if Instant::now() >= deadline {
                return Err("CLI がタイムアウトしました".into());
            }
            thread::sleep(Duration::from_millis(10));
        }
    })();
    if result.is_err() {
        #[cfg(windows)]
        drop(job);
        terminate(&mut child);
    }
    result
}

fn codex_output(output: &str) -> String {
    output
        .lines()
        .filter_map(|line| serde_json::from_str::<Value>(line).ok())
        .filter(|event| {
            event["type"] == "item.completed" && event["item"]["type"] == "agent_message"
        })
        .filter_map(|event| event["item"]["text"].as_str().map(str::to_owned))
        .collect::<Vec<_>>()
        .join("\n")
}

fn chat_cli(
    req: &AiChatRequest,
    model: Option<&str>,
    canceled: &AtomicBool,
) -> Result<String, String> {
    let status = ai_detect_providers()
        .into_iter()
        .find(|status| status.kind == req.provider)
        .ok_or("プロバイダーが見つかりません")?;
    let dir = tempfile::tempdir().map_err(|err| err.to_string())?;
    let mut prompt = tempfile::NamedTempFile::new_in(&dir).map_err(|err| err.to_string())?;
    writeln!(
        prompt,
        "Answer this XR engineering conversation in plain text without using tools.\n{}",
        serde_json::to_string(&req.messages).map_err(|err| err.to_string())?
    )
    .map_err(|err| err.to_string())?;

    let mut executable = status.executable;
    let mut gemini_script = None;
    if req.provider == AiProviderKind::GeminiCli {
        // A PATH entry named gemini may be a shim for a different CLI.
        let supports_plan = executable.as_ref().is_some_and(|path| {
            run_cli(
                Command::new(path)
                    .current_dir(dir.path())
                    .arg("--help")
                    .stdin(Stdio::null()),
                Duration::from_secs(3),
                canceled,
            )
            .is_ok_and(|help| {
                help.contains("--approval-mode")
                    && help.contains("--allowed-mcp-server-names")
                    && help.contains("--policy")
            })
        });
        if supports_plan {
            fs::write(
                dir.path().join("no-tools.toml"),
                "[[rule]]\ntoolName = \"*\"\ndecision = \"deny\"\npriority = 999\n",
            )
            .map_err(|err| err.to_string())?;
        } else {
            gemini_script = status.gemini_script_path;
            executable = gemini_script
                .as_ref()
                .and_then(|_| find_executable(&path_entries(), "python3"));
        }
    }
    if canceled.load(Ordering::Acquire) {
        return Err(CHAT_CANCELED.into());
    }
    let path = executable.ok_or("対応する CLI が PATH に見つかりません")?;
    let input = prompt.reopen().map_err(|err| err.to_string())?;
    let output = run_cli(
        Command::new(path)
            .current_dir(dir.path())
            .env("CI", "1")
            .env("NO_COLOR", "1")
            .env("GROK_DISABLE_AUTOUPDATER", "1")
            .args(cli_args(
                req.provider,
                model,
                prompt.path(),
                gemini_script.as_deref(),
            ))
            .stdin(if req.provider == AiProviderKind::GrokCli {
                Stdio::null()
            } else {
                Stdio::from(input)
            }),
        CHAT_TIMEOUT,
        canceled,
    )?;
    let content = if req.provider == AiProviderKind::CodexCli {
        codex_output(&output)
    } else {
        output
    };
    if content.trim().is_empty() {
        return Err("CLI の応答に本文がありません".into());
    }
    Ok(content.trim().to_owned())
}

fn chat(req: AiChatRequest, canceled: &AtomicBool) -> Result<AiChatResponse, String> {
    if canceled.load(Ordering::Acquire) {
        return Err(CHAT_CANCELED.into());
    }
    if req.messages.is_empty()
        || !req
            .messages
            .iter()
            .any(|message| matches!(message.role, Role::User) && !message.content.trim().is_empty())
        || req
            .messages
            .iter()
            .map(|message| message.content.len())
            .sum::<usize>()
            > MAX_BYTES
    {
        return Err("128 KiB 以内でユーザーのメッセージを指定してください".into());
    }
    let model = req
        .model
        .as_deref()
        .map(str::trim)
        .filter(|name| !name.is_empty());
    if model.is_some_and(|name| {
        name.len() > 256 || name.starts_with('-') || name.chars().any(char::is_control)
    }) {
        return Err("モデル名が無効です".into());
    }
    let content = if req.provider == AiProviderKind::LocalOpenAi {
        let base = validate_url(req.base_url.as_deref().ok_or("ベース URL が必要です")?)?;
        let name = model.ok_or("ローカルモデル名が必要です")?;
        let response = http_agent()
            .post(endpoint(&base, "chat/completions").as_str())
            .timeout(CHAT_TIMEOUT)
            .send_json(json!({"model": name, "messages": req.messages, "stream": false}))
            .map_err(|err| format!("AI サーバーに接続できません: {err}"))?;
        parse_openai_response(&response_json(response)?)?.to_owned()
    } else {
        chat_cli(&req, model, canceled)?
    };
    if canceled.load(Ordering::Acquire) {
        return Err(CHAT_CANCELED.into());
    }
    Ok(AiChatResponse {
        provider: req.provider,
        model: model.map(str::to_owned),
        content: content.replace(['\u{2014}', '\u{2015}'], "-"),
    })
}

#[tauri::command]
pub(crate) async fn ai_chat(
    req: AiChatRequest,
    request_id: Option<u64>,
    state: tauri::State<'_, ChatState>,
) -> Result<AiChatResponse, String> {
    let canceled = Arc::new(AtomicBool::new(false));
    {
        let mut active = state.0.lock().map_err(|err| err.to_string())?;
        if active.is_some() {
            return Err("前の AI リクエストの接続終了を待っています".into());
        }
        *active = Some(ActiveChat {
            id: request_id,
            canceled: canceled.clone(),
        });
    }
    let guard = ChatGuard(state.0.clone());
    let worker_flag = canceled.clone();
    let is_http = req.provider == AiProviderKind::LocalOpenAi;
    let worker = tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        chat(req, &worker_flag)
    });
    if is_http {
        // ureq is synchronous. Release the UI promptly while retaining the slot
        // until the connection returns or hits its existing request deadline.
        while !worker.inner().is_finished() {
            if canceled.load(Ordering::Acquire) {
                return Err(CHAT_CANCELED.into());
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    }
    worker.await.map_err(|err| err.to_string())?
}

#[tauri::command]
pub(crate) fn cancel_ai_chat(
    request_id: Option<u64>,
    state: tauri::State<'_, ChatState>,
) -> Result<bool, String> {
    let active = state.0.lock().map_err(|err| err.to_string())?;
    if let Some(active) = active
        .as_ref()
        .filter(|active| request_id.is_none() || active.id == request_id)
    {
        active.canceled.store(true, Ordering::Release);
        return Ok(true);
    }
    Ok(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancel_stops_a_running_chat_within_one_second() {
        let directory = tempfile::tempdir().unwrap();
        let marker = directory.path().join("started");
        #[cfg(unix)]
        let mut command = {
            let mut command = Command::new("sh");
            command.args(["-c", "echo started > started; exec sleep 30"]);
            command
        };
        #[cfg(windows)]
        let mut command = {
            let mut command = Command::new("powershell.exe");
            command.args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "Set-Content started ready; Start-Sleep -Seconds 30",
            ]);
            command
        };
        command.current_dir(directory.path());
        let canceled = Arc::new(AtomicBool::new(false));
        let flag = canceled.clone();
        let (tx, rx) = mpsc::channel();
        let worker = thread::spawn(move || {
            let _ = tx.send(run_cli(&mut command, Duration::from_secs(5), &flag));
        });
        let deadline = Instant::now() + Duration::from_secs(4);
        while !marker.exists() && Instant::now() < deadline {
            thread::sleep(Duration::from_millis(10));
        }
        assert!(marker.exists(), "child never started");
        canceled.store(true, Ordering::Release);
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(1))
                .unwrap()
                .unwrap_err(),
            CHAT_CANCELED
        );
        worker.join().unwrap();
    }

    #[test]
    fn accepts_http_and_preserves_openai_prefix() {
        let base = validate_url(" http://[::1]:11434/v1/ ").unwrap();
        assert_eq!(
            endpoint(&base, "models").as_str(),
            "http://[::1]:11434/v1/models"
        );
        assert_eq!(
            endpoint(&base, "api/tags").as_str(),
            "http://[::1]:11434/api/tags"
        );
        let base = validate_url("https://example.com").unwrap();
        assert_eq!(
            endpoint(&base, "chat/completions").as_str(),
            "https://example.com/chat/completions"
        );
    }

    #[test]
    fn rejects_invalid_urls_and_embedded_credentials() {
        for invalid in [
            "",
            "file:///tmp/models",
            "ftp://localhost",
            "localhost:11434",
            "http:localhost",
            "http://",
            "http://user:secret@127.0.0.1",
            "http://localhost/#",
            "http://localhost/?x=1",
            "http://local\nhost",
            "http://localhost\\v1",
        ] {
            assert!(validate_url(invalid).is_err(), "{invalid:?}");
        }
    }

    #[test]
    fn parses_chat_and_model_responses() {
        assert_eq!(
            parse_openai_response(&json!({"choices": [{"message": {"content": "左右眼"}}]}))
                .unwrap(),
            "左右眼"
        );
        for invalid in [
            json!({"choices": []}),
            json!({"choices": [{"message": {"content": null}}]}),
            json!({"choices": [{"message": {"content": " "}}]}),
        ] {
            assert!(parse_openai_response(&invalid).is_err());
        }
        assert_eq!(
            parse_models(
                &json!({"data":[{"id":"z"},{"id":"a"},{"id":"a"},{"id":3}]}),
                "data",
                "id"
            )
            .unwrap(),
            ["a", "z"]
        );
        assert_eq!(
            parse_models(
                &json!({"models":[{"model":"local:latest"}]}),
                "models",
                "name"
            )
            .unwrap(),
            ["local:latest"]
        );
    }

    #[test]
    fn lists_ollama_after_openai_failure() {
        use std::io::{BufRead, BufReader};
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let url = validate_url(&format!("http://{}/v1", listener.local_addr().unwrap())).unwrap();
        let server = thread::spawn(move || {
            for (path, status, body) in [
                ("/v1/models", "404 Not Found", "{}"),
                ("/api/tags", "200 OK", "{\"models\":[{\"name\":\"forge\"}]}"),
            ] {
                let (mut socket, _) = listener.accept().unwrap();
                socket
                    .set_read_timeout(Some(Duration::from_secs(2)))
                    .unwrap();
                let mut request = String::new();
                let mut reader = BufReader::new(&socket);
                reader.read_line(&mut request).unwrap();
                assert_eq!(request, format!("GET {path} HTTP/1.1\r\n"));
                loop {
                    let mut header = String::new();
                    if reader.read_line(&mut header).unwrap() == 0 || header == "\r\n" {
                        break;
                    }
                }
                write!(
                    socket,
                    "HTTP/1.1 {status}\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",
                    body.len()
                )
                .unwrap();
            }
        });
        assert_eq!(
            list_models(&url, Instant::now() + LIST_TIMEOUT).unwrap(),
            ["forge"]
        );
        server.join().unwrap();
    }

    #[test]
    fn detects_path_entries_and_gemini_script_without_running_them() {
        let temp = tempfile::tempdir().unwrap();
        let bin = temp.path().join("bin");
        fs::create_dir(&bin).unwrap();
        for name in ["codex", "claude", "grok", "ollama"] {
            #[cfg(windows)]
            let name = format!("{name}.exe");
            let path = bin.join(name);
            fs::write(&path, "fixture").unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                fs::set_permissions(
                    &path,
                    fs::Permissions::from_mode(if name == "claude" { 0o644 } else { 0o755 }),
                )
                .unwrap();
            }
        }
        let folder = temp.path().join("gemini-api");
        fs::create_dir(&folder).unwrap();
        fs::write(folder.join("gemini_api.py"), "# fixture").unwrap();
        let statuses = detect(&[bin], Some(temp.path()));
        assert_eq!(statuses.len(), 5);
        assert!(statuses[0].available && statuses[0].ollama_path.is_some());
        assert!(statuses[1].available);
        #[cfg(unix)]
        assert!(!statuses[2].available);
        assert!(
            statuses[3].available
                && statuses[3].executable.is_none()
                && statuses[3].gemini_script_path.is_some()
        );
        assert!(statuses[4].available);
        assert!(detect(&[], None)[0].available);
    }

    #[test]
    fn builds_noninteractive_provider_arguments() {
        use AiProviderKind::*;
        let prompt = Path::new("test dir/prompt.txt");
        for (provider, mode) in [
            (CodexCli, "read-only"),
            (ClaudeCli, "--print"),
            (GeminiCli, "plan"),
            (GrokCli, "--prompt-file"),
        ] {
            let args = cli_args(provider, Some("chosen/model"), prompt, None);
            assert!(args.iter().any(|arg| arg == mode), "{provider:?}");
            assert!(args.iter().any(|arg| arg == "--model=chosen/model"));
            assert!(!args
                .iter()
                .any(|arg| arg == "--yolo" || arg == "--always-approve"));
        }
        assert_eq!(cli_args(CodexCli, None, prompt, None).last().unwrap(), "-");
        let script = Path::new("gemini-api/gemini_api.py");
        let args = cli_args(GeminiCli, None, prompt, Some(script));
        assert_eq!(args[0], script.as_os_str());
        assert!(args.iter().any(|arg| arg == "--no-auto-attach"));
        assert_eq!(
            cli_args(GrokCli, None, prompt, None).last().unwrap(),
            prompt.as_os_str()
        );
    }

    #[test]
    fn extracts_only_codex_assistant_messages_from_ndjson() {
        let events = "{\"type\":\"item.completed\",\"item\":{\"type\":\"reasoning\",\"text\":\"ignore\"}}\n\
                      {\"type\":\"item.completed\",\"item\":{\"type\":\"agent_message\",\"text\":\"first\"}}\n\
                      {\"type\":\"item.completed\",\"item\":{\"type\":\"agent_message\",\"text\":\"second\"}}";
        assert_eq!(codex_output(events), "first\nsecond");
    }

    #[cfg(unix)]
    #[test]
    fn stops_hung_or_oversized_cli_and_drains_both_streams() {
        let timeout = Duration::from_millis(100);
        let mut hung = Command::new("sh");
        hung.args(["-c", "sleep 30 & wait"]);
        let start = Instant::now();
        assert!(run_cli(&mut hung, timeout, &AtomicBool::new(false))
            .unwrap_err()
            .contains("タイムアウト"));
        assert!(start.elapsed() < Duration::from_secs(2));

        let mut large = Command::new("sh");
        large.args([
            "-c",
            "head -c 100000 /dev/zero; head -c 50000 /dev/zero >&2",
        ]);
        assert!(
            run_cli(&mut large, Duration::from_secs(2), &AtomicBool::new(false))
                .unwrap_err()
                .contains("128 KiB")
        );

        let mut normal = Command::new("sh");
        normal.args(["-c", "printf 'answer'; printf 'diagnostic' >&2"]);
        assert_eq!(
            run_cli(&mut normal, Duration::from_secs(2), &AtomicBool::new(false)).unwrap(),
            "answer"
        );
    }
}

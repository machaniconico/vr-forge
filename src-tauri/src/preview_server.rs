use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use std::{
    io::{self, Read, Write},
    net::{TcpListener, TcpStream, UdpSocket},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};
use tauri::State;

const MODEL_LIMIT: usize = 50_000_000;

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct PreviewServerInfo {
    running: bool,
    port: u16,
    local_url: String,
    lan_url: Option<String>,
    allow_lan: bool,
    has_model: bool,
}

struct Content {
    html: String,
    model: Option<Vec<u8>>,
    allow_lan: bool,
    stopped: AtomicBool,
}

struct Server {
    info: PreviewServerInfo,
    content: Arc<Content>,
    workers: Vec<JoinHandle<()>>,
}

impl Drop for Server {
    fn drop(&mut self) {
        self.content.stopped.store(true, Ordering::Release);
        for worker in self.workers.drain(..) {
            let _ = worker.join();
        }
    }
}

#[derive(Default)]
pub(crate) struct PreviewServerState {
    server: Mutex<Option<Server>>,
    exiting: AtomicBool,
}

fn lan_url(port: u16) -> Option<String> {
    // Ask the OS for the outbound interface. No datagram is sent.
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.0.2.1:80").ok()?;
    let ip = socket.local_addr().ok()?.ip();
    (!ip.is_loopback() && !ip.is_unspecified()).then(|| format!("http://{ip}:{port}"))
}

impl PreviewServerState {
    fn lock(&self) -> std::sync::MutexGuard<'_, Option<Server>> {
        self.server.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn stop(&self) {
        *self.lock() = None;
    }

    pub(crate) fn shutdown(&self) {
        self.exiting.store(true, Ordering::Release);
        self.stop();
    }

    fn start(
        &self,
        html: String,
        encoded: Option<String>,
        port: u16,
        lan: bool,
    ) -> Result<PreviewServerInfo, String> {
        if (1..1024).contains(&port) || html.is_empty() || html.len() > 4_000_000 {
            return Err("ポート番号または HTML サイズが無効です。".into());
        }
        let model = encoded
            .map(|data| {
                if data.len() > MODEL_LIMIT.div_ceil(3) * 4 {
                    return Err("モデルは 50 MB 以下にしてください。");
                }
                let bytes = STANDARD.decode(data).map_err(|_| "Base64 が無効です。")?;
                if bytes.len() > MODEL_LIMIT || !bytes.starts_with(b"glTF") {
                    return Err("50 MB 以下の GLB / VRM を指定してください。");
                }
                Ok(bytes)
            })
            .transpose()?;
        let mut active = self.lock();
        if self.exiting.load(Ordering::Acquire) || active.is_some() {
            return Err("終了処理中または配信中です。".into());
        }
        let host = if lan { "0.0.0.0" } else { "127.0.0.1" };
        let listener = Arc::new(TcpListener::bind((host, port)).map_err(|e| e.to_string())?);
        listener.set_nonblocking(true).map_err(|e| e.to_string())?;
        let port = listener.local_addr().map_err(|e| e.to_string())?.port();
        let info = PreviewServerInfo {
            running: true,
            port,
            local_url: format!("http://localhost:{port}"),
            lan_url: if lan { lan_url(port) } else { None },
            allow_lan: lan,
            has_model: model.is_some(),
        };
        let mut server = Server {
            info: info.clone(),
            workers: Vec::new(),
            content: Arc::new(Content {
                html,
                model,
                allow_lan: lan,
                stopped: AtomicBool::new(false),
            }),
        };
        for _ in 0..4 {
            let listener = listener.clone();
            let content = server.content.clone();
            server.workers.push(
                thread::Builder::new()
                    .spawn(move || {
                        while !content.stopped.load(Ordering::Acquire) {
                            match listener.accept() {
                                Ok((stream, _)) => {
                                    let _ = serve(stream, &content);
                                }
                                Err(_) => thread::sleep(Duration::from_millis(25)),
                            }
                        }
                    })
                    .map_err(|e| e.to_string())?,
            );
        }
        *active = Some(server);
        Ok(info)
    }
}

fn serve(mut stream: TcpStream, content: &Content) -> io::Result<()> {
    stream.set_nonblocking(false)?;
    stream.set_read_timeout(Some(Duration::from_millis(500)))?;
    stream.set_write_timeout(Some(Duration::from_millis(500)))?;
    respond(&mut stream, content)
}

fn valid_loopback_host(headers: &[u8]) -> bool {
    let mut seen_host = false;
    for line in headers.split(|&byte| byte == b'\n') {
        let line = line.strip_suffix(b"\r").unwrap_or(line);
        if line.first().is_some_and(u8::is_ascii_whitespace) {
            return false;
        }
        let Some(colon) = line.iter().position(|&byte| byte == b':') else {
            continue;
        };
        let name = &line[..colon];
        if !name.trim_ascii_end().eq_ignore_ascii_case(b"host") {
            continue;
        }
        if seen_host || !name.eq_ignore_ascii_case(b"host") {
            return false;
        }
        seen_host = true;
        let Ok(value) = std::str::from_utf8(&line[colon + 1..]) else {
            return false;
        };
        let value = value.trim_matches([' ', '\t']);
        let is_loopback = |host: &str| {
            host.eq_ignore_ascii_case("localhost") || matches!(host, "127.0.0.1" | "[::1]")
        };
        if !is_loopback(value)
            && !value.rsplit_once(':').is_some_and(|(host, port)| {
                is_loopback(host)
                    && port.bytes().all(|byte| byte.is_ascii_digit())
                    && port.parse::<u16>().is_ok()
            })
        {
            return false;
        }
    }
    true
}

fn respond(stream: &mut (impl Read + Write), content: &Content) -> io::Result<()> {
    let start = Instant::now();
    let mut buf = [0; 8192];
    let mut used = 0;
    let header_end = loop {
        if used == buf.len()
            || start.elapsed().as_secs() >= 3
            || content.stopped.load(Ordering::Acquire)
        {
            return Ok(());
        }
        let n = stream.read(&mut buf[used..])?;
        if n == 0 {
            return Ok(());
        }
        used += n;
        let scan_start = used.saturating_sub(n + 3);
        if let Some(end) = buf[scan_start..used]
            .windows(4)
            .position(|w| w == b"\r\n\r\n")
        {
            break scan_start + end;
        }
    };
    let mut lines = buf[..header_end].splitn(2, |&byte| byte == b'\n');
    let line = lines.next().unwrap_or_default();
    let line = line.strip_suffix(b"\r").unwrap_or(line);
    let headers = lines.next().unwrap_or_default();
    let (status, mime, body): (&str, &str, &[u8]) =
        if !content.allow_lan && !valid_loopback_host(headers) {
            ("403 Forbidden", "text/plain", b"Forbidden")
        } else {
            let response = match line {
                b"GET / HTTP/1.1" | b"GET /index.html HTTP/1.1" => {
                    Some(("text/html; charset=utf-8", content.html.as_bytes()))
                }
                b"GET /model.glb HTTP/1.1" => {
                    content.model.as_deref().map(|b| ("model/gltf-binary", b))
                }
                _ => None,
            };
            match response {
                Some((mime, body)) => ("200 OK", mime, body),
                None => ("404 Not Found", "text/plain", b"Not Found"),
            }
        };
    let headers = format!("HTTP/1.1 {status}\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nCross-Origin-Resource-Policy: same-origin\r\nConnection: close\r\n\r\n", body.len());
    let deadline = Instant::now() + Duration::from_secs(60);
    for mut bytes in [headers.as_bytes(), body] {
        while !bytes.is_empty() {
            if content.stopped.load(Ordering::Acquire) {
                return Ok(());
            }
            if Instant::now() >= deadline {
                return Err(io::ErrorKind::TimedOut.into());
            }
            match stream.write(bytes) {
                Ok(0) => return Err(io::ErrorKind::WriteZero.into()),
                Ok(n) => bytes = &bytes[n..],
                Err(error)
                    if matches!(
                        error.kind(),
                        io::ErrorKind::WouldBlock
                            | io::ErrorKind::TimedOut
                            | io::ErrorKind::Interrupted
                    ) =>
                {
                    continue
                }
                Err(error) => return Err(error),
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn preview_server_start(
    state: State<'_, PreviewServerState>,
    html: String,
    model_base64: Option<String>,
    port: Option<u16>,
    allow_lan: Option<bool>,
) -> Result<PreviewServerInfo, String> {
    state.start(
        html,
        model_base64,
        port.unwrap_or_default(),
        allow_lan == Some(true),
    )
}

#[tauri::command]
pub(crate) async fn preview_server_stop(
    state: State<'_, PreviewServerState>,
) -> Result<(), String> {
    state.stop();
    Ok(())
}

#[tauri::command]
pub(crate) fn preview_server_status(
    state: State<'_, PreviewServerState>,
) -> Result<PreviewServerInfo, String> {
    Ok(state
        .lock()
        .as_ref()
        .map(|s| s.info.clone())
        .unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validate_before_binding() {
        let state = PreviewServerState::default();
        assert!(state
            .start("x".into(), None, 1023, false)
            .unwrap_err()
            .contains("ポート"));
        assert!(state
            .start("x".into(), Some("!".into()), 0, false)
            .unwrap_err()
            .contains("Base64"));
        assert!(state
            .start("x".into(), Some(STANDARD.encode(b"invalid")), 0, false)
            .unwrap_err()
            .contains("GLB"));
    }

    fn request_with_headers(content: &Content, path: &str, headers: &str) -> Vec<u8> {
        let input = format!("GET {path} HTTP/1.1\r\n{headers}\r\n").into_bytes();
        let pos = input.len();
        let mut stream = io::Cursor::new(input);
        respond(&mut stream, content).unwrap();
        stream.into_inner().split_off(pos)
    }

    #[test]
    fn bounded_http_responses_without_network() {
        let mut content = Content {
            html: "プレビュー".into(),
            model: None,
            allow_lan: false,
            stopped: AtomicBool::new(false),
        };
        fn request(content: &Content, path: &str) -> Vec<u8> {
            request_with_headers(content, path, "Host: localhost\r\n")
        }
        for path in ["/", "/index.html"] {
            let output = request(&content, path);
            assert!(output.starts_with(b"HTTP/1.1 200 OK"));
            assert!(output.ends_with(content.html.as_bytes()));
        }
        for path in [
            "/model.glb",
            "/../etc/passwd",
            "/%2e%2e/secret",
            "/index.html?query",
        ] {
            assert!(request(&content, path).starts_with(b"HTTP/1.1 404 Not Found"));
        }
        assert!(request(&content, &"a".repeat(8192)).is_empty());
        content.model = Some(vec![0, 255, 1]);
        let bytes = request(&content, "/model.glb");
        assert!(bytes.ends_with(b"\r\n\r\n\x00\xff\x01"));
    }

    #[test]
    fn loopback_requests_require_a_valid_host_when_present() {
        let mut content = Content {
            html: "preview".into(),
            model: None,
            allow_lan: false,
            stopped: AtomicBool::new(false),
        };
        for headers in [
            "",
            "hOsT:\tLOCALHOST:1420 \t\r\n",
            "Host: 127.0.0.1\r\n",
            "Host: [::1]:1420\r\n",
        ] {
            assert!(request_with_headers(&content, "/", headers).starts_with(b"HTTP/1.1 200 OK"));
        }
        for headers in [
            "Host: example.test:1420\r\n",
            "Host: localhost.example.test\r\n",
            "Host: localhost:65536\r\n",
            "Host: localhost:\r\n",
            "Host: \r\n",
            "Host: localhost\r\nHost: example.test\r\n",
        ] {
            assert!(
                request_with_headers(&content, "/", headers).starts_with(b"HTTP/1.1 403 Forbidden")
            );
        }
        content.allow_lan = true;
        assert!(
            request_with_headers(&content, "/", "Host: example.test:1420\r\n")
                .starts_with(b"HTTP/1.1 200 OK")
        );
    }

    #[test]
    fn retries_transient_write_errors_and_preserves_partial_writes() {
        struct IntermittentStream {
            input: &'static [u8],
            output: Vec<u8>,
            writes: usize,
        }

        impl Read for IntermittentStream {
            fn read(&mut self, bytes: &mut [u8]) -> io::Result<usize> {
                self.input.read(bytes)
            }
        }

        impl Write for IntermittentStream {
            fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
                self.writes += 1;
                match self.writes % 4 {
                    1 => Err(io::ErrorKind::WouldBlock.into()),
                    2 => Err(io::ErrorKind::TimedOut.into()),
                    3 => Err(io::ErrorKind::Interrupted.into()),
                    _ => self.output.write(&bytes[..bytes.len().min(7)]),
                }
            }

            fn flush(&mut self) -> io::Result<()> {
                Ok(())
            }
        }

        let content = Content {
            html: String::new(),
            model: Some((0..4096).map(|index| (index % 251) as u8).collect()),
            allow_lan: false,
            stopped: AtomicBool::new(false),
        };
        let mut stream = IntermittentStream {
            input: b"GET /model.glb HTTP/1.1\r\nHost: localhost\r\n\r\n",
            output: Vec::new(),
            writes: 0,
        };
        respond(&mut stream, &content).unwrap();
        assert!(stream.output.ends_with(content.model.as_deref().unwrap()));
        assert_eq!(
            stream.output,
            request_with_headers(&content, "/model.glb", "Host: localhost\r\n")
        );
    }

    #[test]
    fn serve_only_memory_and_release_port() {
        let state = PreviewServerState::default();
        let model = b"glTF\x02\x00\xff";
        let info = state
            .start(
                "<html>VR</html>".into(),
                Some(STANDARD.encode(model)),
                0,
                false,
            )
            .unwrap();
        assert!(!info.allow_lan && info.lan_url.is_none());
        let addr = ("127.0.0.1", info.port);
        let get = |path: &str| {
            let mut socket = TcpStream::connect(addr).unwrap();
            write!(socket, "GET {path} HTTP/1.1\r\nHost: localhost\r\n\r\n").unwrap();
            let mut bytes = Vec::new();
            socket.read_to_end(&mut bytes).unwrap();
            bytes
        };
        for path in ["/", "/index.html"] {
            let html = get(path);
            assert!(html.starts_with(b"HTTP/1.1 200 OK\r\nContent-Type: text/html"));
            assert!(html.ends_with(b"\r\n\r\n<html>VR</html>"));
        }
        let bytes = get("/model.glb");
        let offset = bytes.windows(4).position(|w| w == b"\r\n\r\n").unwrap() + 4;
        assert_eq!(&bytes[offset..], model);
        for path in ["/../etc/passwd", "/model.glb?x", "/favicon.ico"] {
            assert!(get(path).starts_with(b"HTTP/1.1 404 Not Found"));
        }
        state.stop();
        assert!(TcpStream::connect(addr).is_err());
        state.shutdown();
        assert!(state.start("x".into(), None, 0, false).is_err());
    }
}

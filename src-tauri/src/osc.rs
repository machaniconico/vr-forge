use base64::{engine::general_purpose::STANDARD, Engine};
use rosc::{decoder, encoder, OscMessage, OscPacket, OscType};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{self, ErrorKind, Read},
    net::{Ipv4Addr, Ipv6Addr, SocketAddr, ToSocketAddrs, UdpSocket},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, State};

const READ_TIMEOUT: Duration = Duration::from_millis(16);
const LIVE_BATCH_SIZE: usize = 128;
// Bound the input to rosc's recursive bundle decoder.
const MAX_PACKET_SIZE: usize = decoder::MTU;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", content = "value", rename_all = "lowercase")]
pub(crate) enum OscArgDto {
    Int(i32),
    Float(f32),
    String(String),
    Bool(bool),
}

impl From<OscArgDto> for OscType {
    fn from(arg: OscArgDto) -> Self {
        match arg {
            OscArgDto::Int(value) => Self::Int(value),
            OscArgDto::Float(value) => Self::Float(value),
            OscArgDto::String(value) => Self::String(value),
            OscArgDto::Bool(value) => Self::Bool(value),
        }
    }
}

impl TryFrom<OscType> for OscArgDto {
    type Error = ();

    fn try_from(arg: OscType) -> Result<Self, Self::Error> {
        match arg {
            OscType::Int(value) => Ok(Self::Int(value)),
            OscType::Float(value) if value.is_finite() => Ok(Self::Float(value)),
            OscType::String(value) => Ok(Self::String(value)),
            OscType::Bool(value) => Ok(Self::Bool(value)),
            _ => Err(()),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub(crate) struct OscMessageDto {
    address: String,
    args: Vec<OscArgDto>,
    source: String,
    timestamp_ms: u64,
}

fn encode_message(address: String, args: Vec<OscArgDto>) -> Result<Vec<u8>, String> {
    if !address.starts_with('/') || address.contains('\0') {
        return Err("OSC address must start with '/' and contain no NUL characters".into());
    }
    for arg in &args {
        match arg {
            OscArgDto::Float(value) if !value.is_finite() => {
                return Err("OSC float must be finite".into());
            }
            OscArgDto::String(value) if value.contains('\0') => {
                return Err("OSC string must contain no NUL characters".into());
            }
            _ => {}
        }
    }

    let packet = OscPacket::Message(OscMessage {
        addr: address,
        args: args.into_iter().map(OscType::from).collect(),
    });
    let bytes = encoder::encode(&packet).map_err(|err| format!("Could not encode OSC: {err}"))?;
    if bytes.len() > MAX_PACKET_SIZE {
        return Err(format!("OSC packet exceeds {MAX_PACKET_SIZE} bytes"));
    }
    Ok(bytes)
}

fn send_datagram(host: &str, port: u16, bytes: &[u8]) -> io::Result<()> {
    let host = host
        .strip_prefix('[')
        .and_then(|host| host.strip_suffix(']'))
        .unwrap_or(host);
    let mut destinations: Vec<_> = (host, port).to_socket_addrs()?.collect();
    destinations.sort_by_key(|address| address.is_ipv6());

    let mut last_error = io::Error::new(ErrorKind::AddrNotAvailable, "host has no UDP address");
    for destination in destinations {
        let socket = match destination {
            SocketAddr::V4(_) => UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)),
            SocketAddr::V6(_) => UdpSocket::bind((Ipv6Addr::UNSPECIFIED, 0)),
        };
        match socket.and_then(|socket| socket.send_to(bytes, destination)) {
            Ok(_) => return Ok(()),
            Err(err) => last_error = err,
        }
    }
    Err(last_error)
}

#[tauri::command]
pub(crate) async fn osc_send(
    host: String,
    port: u16,
    address: String,
    args: Vec<OscArgDto>,
) -> Result<(), String> {
    let bytes = encode_message(address, args)?;
    tauri::async_runtime::spawn_blocking(move || {
        send_datagram(&host, port, &bytes)
            .map_err(|err| format!("Could not send OSC to {host}:{port}: {err}"))
    })
    .await
    .map_err(|err| err.to_string())?
}

#[derive(Default)]
pub(crate) struct OscListenerState(Mutex<Option<Listener>>, Arc<Mutex<Recording>>);

const MAX_RECORDING_BYTES: usize = 8 * 1024 * 1024;
const MAX_RECORDING_PACKETS: usize = 10_000;
const MAX_RECORDING_TIME: Duration = Duration::from_secs(120);

#[derive(Default)]
struct Recording {
    started: Option<Instant>,
    packets: Vec<RawPacket>,
    bytes: usize,
    limit_reached: bool,
}

#[derive(Clone)]
struct RawPacket {
    offset_us: u64,
    source: String,
    bytes: Vec<u8>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RecordingStatus {
    recording: bool,
    packet_count: usize,
    limit_reached: bool,
}

impl Recording {
    fn status(&mut self) -> RecordingStatus {
        if self
            .started
            .is_some_and(|started| started.elapsed() >= MAX_RECORDING_TIME)
        {
            self.started = None;
            self.limit_reached = true;
        }
        RecordingStatus {
            recording: self.started.is_some(),
            packet_count: self.packets.len(),
            limit_reached: self.limit_reached,
        }
    }

    fn capture(&mut self, source: SocketAddr, bytes: &[u8]) {
        let Some(started) = self.started else {
            return;
        };
        let elapsed = started.elapsed();
        if self.bytes + bytes.len() > MAX_RECORDING_BYTES
            || self.packets.len() >= MAX_RECORDING_PACKETS
            || elapsed >= MAX_RECORDING_TIME
        {
            self.started = None;
            self.limit_reached = true;
            return;
        }
        self.bytes += bytes.len();
        self.packets.push(RawPacket {
            offset_us: elapsed.as_micros() as u64,
            source: source.to_string(),
            bytes: bytes.to_vec(),
        });
    }
}

fn bind_address(allow_lan: Option<bool>) -> Ipv4Addr {
    if allow_lan == Some(true) {
        Ipv4Addr::UNSPECIFIED
    } else {
        Ipv4Addr::LOCALHOST
    }
}

struct Listener {
    stop: Arc<AtomicBool>,
    thread: JoinHandle<()>,
}

impl OscListenerState {
    fn start(
        &self,
        port: u16,
        allow_lan: Option<bool>,
        on_messages: impl Fn(Vec<OscMessageDto>) + Send + 'static,
    ) -> Result<u16, String> {
        let mut active = self.0.lock().map_err(|err| err.to_string())?;
        if active
            .as_ref()
            .is_some_and(|listener| !listener.thread.is_finished())
        {
            return Err("An OSC listener is already running".into());
        }

        let socket = UdpSocket::bind((bind_address(allow_lan), port))
            .map_err(|err| format!("Could not bind OSC port {port}: {err}"))?;
        let bound_port = socket.local_addr().map_err(|err| err.to_string())?.port();
        socket
            .set_read_timeout(Some(READ_TIMEOUT))
            .map_err(|err| err.to_string())?;

        let stop = Arc::new(AtomicBool::new(false));
        let stop_worker = Arc::clone(&stop);
        let recording = Arc::clone(&self.1);
        let thread = thread::Builder::new()
            .name("osc-listener".into())
            .spawn(move || receive_messages(socket, &stop_worker, &recording, on_messages))
            .map_err(|err| format!("Could not start OSC listener: {err}"))?;
        *active = Some(Listener { stop, thread });
        Ok(bound_port)
    }

    pub(crate) fn stop(&self) -> Result<(), String> {
        // Keep the lock through join so a concurrent start sees the port released.
        let mut active = self.0.lock().map_err(|err| err.to_string())?;
        if let Some(listener) = active.take() {
            listener.stop.store(true, Ordering::Relaxed);
            listener
                .thread
                .join()
                .map_err(|_| "OSC listener panicked".to_string())?;
        }
        self.1.lock().map_err(|err| err.to_string())?.started = None;
        Ok(())
    }
}

impl Drop for OscListenerState {
    fn drop(&mut self) {
        let _ = self.stop();
    }
}

fn decode_messages(
    bytes: &[u8],
    source: &str,
    timestamp_ms: u64,
    mut on_message: impl FnMut(OscMessageDto),
) {
    if bytes.len() > MAX_PACKET_SIZE {
        return;
    }
    let Ok(([], packet)) = decoder::decode_udp(bytes) else {
        return;
    };
    let mut packets = vec![packet];
    while let Some(packet) = packets.pop() {
        match packet {
            OscPacket::Bundle(bundle) => packets.extend(bundle.content.into_iter().rev()),
            OscPacket::Message(message) => {
                if let Ok(args) = message.args.into_iter().map(OscArgDto::try_from).collect() {
                    on_message(OscMessageDto {
                        address: message.addr,
                        args,
                        source: source.to_owned(),
                        timestamp_ms,
                    });
                }
            }
        }
    }
}

fn receive_messages(
    socket: UdpSocket,
    stop: &AtomicBool,
    recording: &Mutex<Recording>,
    on_messages: impl Fn(Vec<OscMessageDto>),
) {
    // Keep raw datagrams intact, including packets the live monitor cannot decode.
    let mut buffer = [0; 65_535];
    let mut batch = Vec::new();
    let mut flushed = Instant::now();
    while !stop.load(Ordering::Relaxed) {
        match socket.recv_from(&mut buffer) {
            Ok((size, source)) => {
                if let Ok(mut recording) = recording.lock() {
                    recording.capture(source, &buffer[..size]);
                }
                let timestamp_ms = SystemTime::now()
                    .duration_since(UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_millis() as u64;
                decode_messages(
                    &buffer[..size],
                    &source.to_string(),
                    timestamp_ms,
                    |message| batch.push(message),
                );
            }
            Err(err)
                if matches!(
                    err.kind(),
                    ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted
                ) => {}
            Err(_) => break,
        }
        if !batch.is_empty()
            && (batch.len() >= LIVE_BATCH_SIZE || flushed.elapsed() >= READ_TIMEOUT)
        {
            on_messages(std::mem::take(&mut batch));
            flushed = Instant::now();
        }
    }
    if !batch.is_empty() {
        on_messages(batch);
    }
    if let Ok(mut recording) = recording.lock() {
        recording.started = None;
    }
}

#[tauri::command]
pub(crate) fn osc_start_listener(
    webview: tauri::Webview,
    app: AppHandle,
    state: State<'_, OscListenerState>,
    port: u16,
    allow_lan: Option<bool>,
    messages: Option<tauri::ipc::JavaScriptChannelId>,
) -> Result<u16, String> {
    let channel = messages.map(|id| id.channel_on::<_, Vec<OscMessageDto>>(webview));
    state.start(port, allow_lan, move |batch| {
        if let Some(channel) = &channel {
            let _ = channel.send(batch);
        } else {
            for message in batch {
                let _ = app.emit("osc://message", message);
            }
        }
    })
}

#[tauri::command]
pub(crate) fn osc_stop_listener(state: State<'_, OscListenerState>) -> Result<(), String> {
    state.stop()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;

    #[test]
    fn lan_bind_requires_explicit_opt_in() {
        assert_eq!(bind_address(None), Ipv4Addr::LOCALHOST);
        assert_eq!(bind_address(Some(false)), Ipv4Addr::LOCALHOST);
        assert_eq!(bind_address(Some(true)), Ipv4Addr::UNSPECIFIED);
    }

    #[test]
    fn records_and_returns_packets_in_order() {
        let mut recording = Recording {
            started: Some(Instant::now()),
            ..Default::default()
        };
        let source: SocketAddr = "127.0.0.1:9000".parse().unwrap();
        let first = encode_message("/first".into(), vec![]).unwrap();
        let second = encode_message("/second".into(), vec![]).unwrap();
        recording.capture(source, &first);
        recording.capture(source, &second);
        assert_eq!(recording.packets.len(), 2);
        assert_eq!(recording.packets[0].bytes, first);
        assert_eq!(recording.packets[1].bytes, second);
        assert!(recording.packets[0].offset_us <= recording.packets[1].offset_us);
    }

    #[test]
    fn reads_vrchat_avatar_fixture() {
        let root = tempfile::tempdir().unwrap();
        let avatars = root.path().join("usr_test/Avatars");
        fs::create_dir_all(&avatars).unwrap();
        fs::write(avatars.join("avtr_test.json"), r#"{"id":"avtr_test","name":"Test","parameters":[{"name":"Toggle","input":{"address":"/avatar/parameters/Toggle","type":"Bool"}}]}"#).unwrap();
        let avatars = avatars_in(root.path());
        assert_eq!(avatars.len(), 1);
        assert_eq!(
            avatars[0].parameters[0].input.as_ref().unwrap().kind,
            "Bool"
        );
    }

    fn sample_args() -> Vec<OscArgDto> {
        vec![
            OscArgDto::Int(-42),
            OscArgDto::Float(0.75),
            OscArgDto::String("VR Forge".into()),
            OscArgDto::Bool(true),
            OscArgDto::Bool(false),
        ]
    }

    #[test]
    fn osc_encoding_round_trips_all_dto_types() {
        let bytes = encode_message("/avatar/parameters/test".into(), sample_args()).unwrap();
        let (remaining, packet) = decoder::decode_udp(&bytes).unwrap();
        assert!(remaining.is_empty());
        let OscPacket::Message(message) = packet else {
            panic!("expected an OSC message");
        };
        assert_eq!(message.addr, "/avatar/parameters/test");
        let args = message
            .args
            .into_iter()
            .map(OscArgDto::try_from)
            .collect::<Result<Vec<_>, _>>()
            .unwrap();
        assert_eq!(args, sample_args());
    }

    #[test]
    fn osc_udp_loopback_releases_the_ephemeral_port_on_stop() {
        let state = OscListenerState::default();
        let (tx, rx) = mpsc::channel();
        let port = state
            .start(0, None, move |message| {
                for item in message {
                    let _ = tx.send(item);
                }
            })
            .unwrap();
        assert_ne!(port, 0);
        assert!(state.start(port, None, |_| {}).is_err());

        let bytes = encode_message("/test/loopback".into(), sample_args()).unwrap();
        send_datagram("127.0.0.1", port, &bytes).unwrap();
        let message = rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(message.address, "/test/loopback");
        assert_eq!(message.args, sample_args());
        assert!(message.source.starts_with("127.0.0.1:"));
        assert!(message.timestamp_ms > 0);

        state.stop().unwrap();
        state.stop().unwrap();
        assert_eq!(state.start(port, None, |_| {}).unwrap(), port);
        state.stop().unwrap();
    }
}

#[tauri::command]
pub(crate) fn start_osc_recording(
    state: State<'_, OscListenerState>,
) -> Result<RecordingStatus, String> {
    let listener = state.0.lock().map_err(|err| err.to_string())?;
    if !listener
        .as_ref()
        .is_some_and(|listener| !listener.thread.is_finished())
    {
        return Err("Start the OSC listener before recording".into());
    }
    let mut recording = state.1.lock().map_err(|err| err.to_string())?;
    if recording.status().recording {
        return Err("OSC recording is already running".into());
    }
    *recording = Recording {
        started: Some(Instant::now()),
        ..Default::default()
    };
    Ok(recording.status())
}

#[tauri::command]
pub(crate) fn stop_osc_recording(
    state: State<'_, OscListenerState>,
) -> Result<RecordingStatus, String> {
    let mut recording = state.1.lock().map_err(|err| err.to_string())?;
    recording.status();
    recording.started = None;
    Ok(recording.status())
}

#[tauri::command]
pub(crate) fn get_osc_recording_status(
    state: State<'_, OscListenerState>,
) -> Result<RecordingStatus, String> {
    Ok(state.1.lock().map_err(|err| err.to_string())?.status())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RecordedPacket {
    offset_us: u64,
    source: String,
    bytes_base64: String,
}

#[tauri::command]
pub(crate) async fn get_osc_recording(
    state: State<'_, OscListenerState>,
) -> Result<Vec<RecordedPacket>, String> {
    let recording = state.1.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let packets = recording
            .lock()
            .map_err(|err| err.to_string())?
            .packets
            .clone();
        Ok(packets
            .into_iter()
            .map(|packet| RecordedPacket {
                offset_us: packet.offset_us,
                source: packet.source,
                bytes_base64: STANDARD.encode(packet.bytes),
            })
            .collect())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ReplayPacket {
    offset_us: u64,
    messages: Vec<OscMessageDto>,
}

#[tauri::command]
pub(crate) async fn replay_osc_recording(
    state: State<'_, OscListenerState>,
) -> Result<Vec<ReplayPacket>, String> {
    let recording = state.1.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut recording = recording.lock().map_err(|err| err.to_string())?;
        if recording.status().recording {
            return Err("Stop the recording before replaying it".into());
        }
        let packets = recording.packets.clone();
        drop(recording);
        Ok(packets
            .into_iter()
            .map(|packet| {
                let mut messages = Vec::new();
                decode_messages(
                    &packet.bytes,
                    &packet.source,
                    packet.offset_us / 1000,
                    |message| messages.push(message),
                );
                ReplayPacket {
                    offset_us: packet.offset_us,
                    messages,
                }
            })
            .collect())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[derive(Serialize, Deserialize)]
pub(crate) struct AvatarParameter {
    name: String,
    input: Option<AvatarEndpoint>,
    output: Option<AvatarEndpoint>,
}

#[derive(Serialize, Deserialize)]
struct AvatarEndpoint {
    address: String,
    #[serde(rename = "type")]
    kind: String,
}

#[derive(Serialize, Deserialize)]
pub(crate) struct VrchatAvatar {
    id: String,
    name: String,
    parameters: Vec<AvatarParameter>,
}

fn avatar_entries(dir: &Path) -> impl Iterator<Item = fs::DirEntry> {
    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .take(1000)
        .filter_map(Result::ok)
        .filter(|entry| {
            entry
                .path()
                .symlink_metadata()
                .is_ok_and(|meta| !crate::storage::is_link(&meta))
        })
}

fn avatars_in(root: &Path) -> Vec<VrchatAvatar> {
    if !root
        .symlink_metadata()
        .is_ok_and(|meta| meta.is_dir() && !crate::storage::is_link(&meta))
    {
        return Vec::new();
    }
    let mut avatars = Vec::new();
    for user in
        avatar_entries(root).filter(|entry| entry.file_name().to_string_lossy().starts_with("usr_"))
    {
        let directory = user.path().join("Avatars");
        if !user.file_type().is_ok_and(|kind| kind.is_dir())
            || !directory
                .symlink_metadata()
                .is_ok_and(|meta| meta.is_dir() && !crate::storage::is_link(&meta))
        {
            continue;
        }
        for config in avatar_entries(&directory).filter(|entry| {
            entry
                .path()
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("json"))
        }) {
            const MAX_CONFIG: u64 = 1024 * 1024;
            let path = config.path();
            if !path.symlink_metadata().is_ok_and(|meta| {
                meta.is_file() && !crate::storage::is_link(&meta) && meta.len() <= MAX_CONFIG
            }) {
                continue;
            }
            let mut bytes = Vec::new();
            if fs::File::open(path)
                .and_then(|file| file.take(MAX_CONFIG + 1).read_to_end(&mut bytes))
                .is_ok()
                && bytes.len() as u64 <= MAX_CONFIG
            {
                if let Ok(avatar) = serde_json::from_slice::<VrchatAvatar>(&bytes) {
                    if !avatars
                        .iter()
                        .any(|item: &VrchatAvatar| item.id == avatar.id)
                    {
                        avatars.push(avatar);
                    }
                }
            }
            if avatars.len() == 200 {
                break;
            }
        }
        if avatars.len() == 200 {
            break;
        }
    }
    avatars.sort_by(|a, b| a.name.cmp(&b.name).then_with(|| a.id.cmp(&b.id)));
    avatars
}

#[cfg(windows)]
fn avatar_root() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE")
        .map(|path| PathBuf::from(path).join("AppData/LocalLow/VRChat/VRChat/OSC"))
}

#[cfg(not(windows))]
fn avatar_root() -> Option<PathBuf> {
    let home = PathBuf::from(std::env::var_os("HOME")?);
    let suffix = "steamapps/compatdata/438100/pfx/drive_c/users/steamuser/AppData/LocalLow/VRChat/VRChat/OSC";
    [
        ".local/share/Steam",
        ".steam/steam",
        ".var/app/com.valvesoftware.Steam/data/Steam",
    ]
    .into_iter()
    .map(|root| home.join(root).join(suffix))
    .find(|path| path.is_dir())
}

#[tauri::command]
pub(crate) async fn list_vrchat_osc_avatars() -> Result<Vec<VrchatAvatar>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        avatar_root().map_or_else(Vec::new, |root| avatars_in(&root))
    })
    .await
    .map_err(|err| err.to_string())
}

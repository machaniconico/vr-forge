use rosc::{decoder, encoder, OscMessage, OscPacket, OscType};
use serde::{Deserialize, Serialize};
use std::{
    io::{self, ErrorKind},
    net::{Ipv4Addr, Ipv6Addr, SocketAddr, ToSocketAddrs, UdpSocket},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread::{self, JoinHandle},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, State};

const READ_TIMEOUT: Duration = Duration::from_millis(100);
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
pub(crate) struct OscListenerState(Mutex<Option<Listener>>);

struct Listener {
    stop: Arc<AtomicBool>,
    thread: JoinHandle<()>,
}

impl OscListenerState {
    fn start(
        &self,
        port: u16,
        on_message: impl Fn(OscMessageDto) + Send + 'static,
    ) -> Result<u16, String> {
        let mut active = self.0.lock().map_err(|err| err.to_string())?;
        if active
            .as_ref()
            .is_some_and(|listener| !listener.thread.is_finished())
        {
            return Err("An OSC listener is already running".into());
        }

        let socket = UdpSocket::bind((Ipv4Addr::LOCALHOST, port))
            .map_err(|err| format!("Could not bind OSC port {port}: {err}"))?;
        let bound_port = socket.local_addr().map_err(|err| err.to_string())?.port();
        socket
            .set_read_timeout(Some(READ_TIMEOUT))
            .map_err(|err| err.to_string())?;

        let stop = Arc::new(AtomicBool::new(false));
        let stop_worker = Arc::clone(&stop);
        let thread = thread::Builder::new()
            .name("osc-listener".into())
            .spawn(move || receive_messages(socket, &stop_worker, on_message))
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
        Ok(())
    }
}

impl Drop for OscListenerState {
    fn drop(&mut self) {
        let _ = self.stop();
    }
}

fn receive_messages(socket: UdpSocket, stop: &AtomicBool, on_message: impl Fn(OscMessageDto)) {
    // Read the full datagram so oversized input also gets dropped on Windows.
    let mut buffer = [0; 65_535];
    while !stop.load(Ordering::Relaxed) {
        match socket.recv_from(&mut buffer) {
            Ok((size, source)) if size <= MAX_PACKET_SIZE => {
                if let Ok(([], packet)) = decoder::decode_udp(&buffer[..size]) {
                    let timestamp_ms = SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .unwrap_or_default()
                        .as_millis() as u64;
                    let source = source.to_string();
                    let mut packets = vec![packet];
                    while let Some(packet) = packets.pop() {
                        if stop.load(Ordering::Relaxed) {
                            return;
                        }
                        match packet {
                            OscPacket::Bundle(bundle) => {
                                packets.extend(bundle.content.into_iter().rev());
                            }
                            OscPacket::Message(message) => {
                                if let Ok(args) =
                                    message.args.into_iter().map(OscArgDto::try_from).collect()
                                {
                                    on_message(OscMessageDto {
                                        address: message.addr,
                                        args,
                                        source: source.clone(),
                                        timestamp_ms,
                                    });
                                }
                            }
                        }
                    }
                }
            }
            Ok(_) => {}
            Err(err)
                if matches!(
                    err.kind(),
                    ErrorKind::WouldBlock | ErrorKind::TimedOut | ErrorKind::Interrupted
                ) => {}
            Err(_) => break,
        }
    }
}

#[tauri::command]
pub(crate) fn osc_start_listener(
    app: AppHandle,
    state: State<'_, OscListenerState>,
    port: u16,
) -> Result<u16, String> {
    state.start(port, move |message| {
        let _ = app.emit("osc://message", message);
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
            .start(0, move |message| {
                let _ = tx.send(message);
            })
            .unwrap();
        assert_ne!(port, 0);
        assert!(state.start(port, |_| {}).is_err());

        let bytes = encode_message("/test/loopback".into(), sample_args()).unwrap();
        send_datagram("127.0.0.1", port, &bytes).unwrap();
        let message = rx.recv_timeout(Duration::from_secs(2)).unwrap();
        assert_eq!(message.address, "/test/loopback");
        assert_eq!(message.args, sample_args());
        assert!(message.source.starts_with("127.0.0.1:"));
        assert!(message.timestamp_ms > 0);

        state.stop().unwrap();
        state.stop().unwrap();
        assert_eq!(state.start(port, |_| {}).unwrap(), port);
        state.stop().unwrap();
    }
}

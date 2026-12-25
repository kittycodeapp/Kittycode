//! Discord's local protocol: frames of opcode, length and JSON over a socket or named pipe.

use std::io;
use std::path::{Path, PathBuf};

use serde_json::Value;
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

pub const HANDSHAKE: u32 = 0;
pub const FRAME: u32 = 1;
pub const CLOSE: u32 = 2;
pub const PING: u32 = 3;
pub const PONG: u32 = 4;

/// Discord's answers are small; anything larger is not Discord.
const MAX_FRAME: u32 = 64 * 1024;

pub async fn write_frame(
    writer: &mut (impl AsyncWrite + Unpin),
    opcode: u32,
    data: &Value,
) -> io::Result<()> {
    let body = data.to_string().into_bytes();
    let mut frame = Vec::with_capacity(8 + body.len());
    frame.extend_from_slice(&opcode.to_le_bytes());
    frame.extend_from_slice(&(body.len() as u32).to_le_bytes());
    frame.extend_from_slice(&body);
    writer.write_all(&frame).await?;
    writer.flush().await
}

pub async fn read_frame(reader: &mut (impl AsyncRead + Unpin)) -> io::Result<(u32, Value)> {
    let opcode = reader.read_u32_le().await?;
    let length = reader.read_u32_le().await?;
    if length > MAX_FRAME {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "frame too large",
        ));
    }
    let mut body = vec![0; length as usize];
    reader.read_exact(&mut body).await?;
    Ok((opcode, serde_json::from_slice(&body)?))
}

/// Every place a running Discord may listen on, most likely first.
#[cfg(unix)]
pub fn candidates() -> Vec<PathBuf> {
    let mut directories: Vec<PathBuf> = ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"]
        .iter()
        .filter_map(std::env::var_os)
        .map(PathBuf::from)
        .collect();
    directories.push("/tmp".into());
    directories.dedup();
    let mut paths = Vec::new();
    for directory in directories {
        // The last two are where the Flatpak and Snap builds of Discord put their socket.
        for inside in ["", "app/com.discordapp.Discord", "snap.discord"] {
            for index in 0..10 {
                paths.push(directory.join(inside).join(format!("discord-ipc-{index}")));
            }
        }
    }
    paths
}

#[cfg(windows)]
pub fn candidates() -> Vec<PathBuf> {
    (0..10)
        .map(|index| format!(r"\\?\pipe\discord-ipc-{index}").into())
        .collect()
}

pub(crate) trait Stream: AsyncRead + AsyncWrite + Send + Unpin {}
impl<T: AsyncRead + AsyncWrite + Send + Unpin> Stream for T {}

#[cfg(unix)]
pub(crate) async fn open(path: &Path) -> io::Result<Box<dyn Stream>> {
    Ok(Box::new(tokio::net::UnixStream::connect(path).await?))
}

#[cfg(windows)]
pub(crate) async fn open(path: &Path) -> io::Result<Box<dyn Stream>> {
    let pipe = tokio::net::windows::named_pipe::ClientOptions::new().open(path)?;
    Ok(Box::new(pipe))
}

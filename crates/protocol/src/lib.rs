//! Process transport shared by the Language Server Protocol and the Debug Adapter Protocol.
//!
//! Both protocols frame JSON messages with a `Content-Length` header. This crate owns the child
//! process and the framing; the protocol logic lives with the client.

mod connection;
mod framing;

pub use connection::{Connection, ConnectionError, Event, LaunchSpec, Transport, launch};
pub use framing::{MAX_MESSAGE_SIZE, read_message, write_message};

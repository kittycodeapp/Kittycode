//! Extension packages: manifest validation, installation and permission checks.
//!
//! Extension code runs in a Web Worker and reaches the IDE only by sending messages to its
//! host in the window. File access on its behalf is checked here. The permissions concerning
//! the editor and notifications exist only inside the window and are enforced by the host;
//! see `frontend/src/extensions/host.ts`.

mod manifest;
pub mod market;
mod registry;

pub use manifest::{Manifest, ManifestError, Permission};
pub use registry::{ExtensionError, Installed, Listing, Registry, Status};

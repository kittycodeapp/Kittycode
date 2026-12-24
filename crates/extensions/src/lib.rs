//! Extension packages: manifest validation, installation and permission checks.
//!
//! Extension code runs in a Web Worker without any IPC access. Everything it asks for goes
//! through the host, and the checks that matter are enforced here, not in the UI.

mod manifest;
mod registry;

pub use manifest::{Manifest, ManifestError, Permission};
pub use registry::{ExtensionError, Installed, Listing, Registry};

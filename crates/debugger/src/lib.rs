//! Detection of installed Debug Adapter Protocol adapters.

use std::path::{Path, PathBuf};
use std::process::Command;

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedAdapter {
    /// Value of `type` in a launch configuration.
    pub id: String,
    pub name: String,
    pub command: Option<String>,
    pub args: Vec<String>,
    /// `stdio` or `tcp`.
    pub transport: String,
    pub install_hint: String,
}

fn locate(program: &str, path: &str) -> Option<PathBuf> {
    which::which_in(program, Some(path), Path::new("/")).ok()
}

fn adapter(
    id: &str,
    name: &str,
    command: Option<PathBuf>,
    args: &[&str],
    transport: &str,
    install_hint: &str,
) -> DetectedAdapter {
    DetectedAdapter {
        id: id.into(),
        name: name.into(),
        command: command.map(|path| path.to_string_lossy().into_owned()),
        args: args.iter().map(|a| a.to_string()).collect(),
        transport: transport.into(),
        install_hint: install_hint.into(),
    }
}

fn lldb(path: &str) -> Option<PathBuf> {
    let names = [
        "lldb-dap",
        "lldb-dap-20",
        "lldb-dap-19",
        "lldb-dap-18",
        "lldb-vscode",
    ];
    if let Some(found) = names.iter().find_map(|name| locate(name, path)) {
        return Some(found);
    }
    if cfg!(target_os = "macos") {
        // Apple's command line tools ship lldb-dap without putting it on PATH.
        let output = Command::new("/usr/bin/xcrun")
            .args(["--find", "lldb-dap"])
            .output()
            .ok()?;
        let found = PathBuf::from(String::from_utf8_lossy(&output.stdout).trim());
        return (output.status.success() && found.exists()).then_some(found);
    }
    None
}

/// A Python interpreter that can actually import debugpy.
fn debugpy(path: &str) -> Option<PathBuf> {
    ["python3", "python"]
        .iter()
        .filter_map(|name| locate(name, path))
        .find(|python| {
            let mut probe = Command::new(python);
            probe
                .args(["-c", "import debugpy"])
                // Never import a `debugpy` that happens to sit in the current directory.
                .current_dir("/");
            // No console window for a question asked in the background.
            #[cfg(windows)]
            std::os::windows::process::CommandExt::creation_flags(&mut probe, 0x0800_0000);
            probe.output().is_ok_and(|output| output.status.success())
        })
}

/// Looks every supported adapter up in `path`. Runs short-lived probe processes.
pub fn detect(path: &str) -> Vec<DetectedAdapter> {
    vec![
        adapter(
            "lldb",
            "LLDB (C, C++, Rust)",
            lldb(path),
            &[],
            "stdio",
            "macOS: xcode-select --install. Linux: install the lldb package. Windows: install LLVM",
        ),
        adapter(
            "debugpy",
            "debugpy (Python)",
            debugpy(path),
            &["-m", "debugpy.adapter"],
            "stdio",
            "python3 -m pip install debugpy",
        ),
        adapter(
            "gdb",
            "GDB 14+ (C, C++, Rust)",
            locate("gdb", path),
            &["--interpreter=dap"],
            "stdio",
            "Install GDB 14 or newer",
        ),
        adapter(
            "go",
            "Delve (Go)",
            locate("dlv", path),
            &["dap", "--listen=127.0.0.1:{port}"],
            "tcp",
            "go install github.com/go-delve/delve/cmd/dlv@latest",
        ),
    ]
}

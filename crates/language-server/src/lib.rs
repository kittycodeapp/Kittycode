//! Catalog of known language servers and detection of the ones installed on this machine.

use std::path::{Path, PathBuf};

use serde::Serialize;

pub struct ServerDefinition {
    pub id: &'static str,
    pub name: &'static str,
    /// Editor language ids served by this server.
    pub languages: &'static [&'static str],
    /// Executables to try, in order, each with its arguments.
    pub candidates: &'static [(&'static str, &'static [&'static str])],
    pub install_hint: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedServer {
    pub id: String,
    pub name: String,
    pub languages: Vec<String>,
    /// Absolute path of the executable, or `None` when the server is not installed.
    pub command: Option<String>,
    pub args: Vec<String>,
    pub install_hint: String,
}

pub const CATALOG: &[ServerDefinition] = &[
    ServerDefinition {
        id: "rust-analyzer",
        name: "rust-analyzer",
        languages: &["rust"],
        candidates: &[("rust-analyzer", &[])],
        install_hint: "rustup component add rust-analyzer",
    },
    ServerDefinition {
        id: "typescript",
        name: "TypeScript Language Server",
        languages: &[
            "typescript",
            "typescriptreact",
            "javascript",
            "javascriptreact",
        ],
        candidates: &[("typescript-language-server", &["--stdio"])],
        install_hint: "npm install -g typescript-language-server typescript@6",
    },
    ServerDefinition {
        id: "python",
        name: "Pyright",
        languages: &["python"],
        candidates: &[
            ("pyright-langserver", &["--stdio"]),
            ("basedpyright-langserver", &["--stdio"]),
            ("pylsp", &[]),
        ],
        install_hint: "npm install -g pyright",
    },
    ServerDefinition {
        id: "clangd",
        name: "clangd",
        languages: &["c", "cpp"],
        candidates: &[("clangd", &[]), ("clangd-19", &[]), ("clangd-18", &[])],
        install_hint: "Install LLVM (macOS: xcode-select --install)",
    },
    ServerDefinition {
        id: "gopls",
        name: "gopls",
        languages: &["go"],
        candidates: &[("gopls", &[])],
        install_hint: "go install golang.org/x/tools/gopls@latest",
    },
    ServerDefinition {
        id: "html",
        name: "HTML Language Server",
        languages: &["html"],
        candidates: &[("vscode-html-language-server", &["--stdio"])],
        install_hint: "npm install -g vscode-langservers-extracted",
    },
    ServerDefinition {
        id: "css",
        name: "CSS Language Server",
        languages: &["css", "scss", "less"],
        candidates: &[("vscode-css-language-server", &["--stdio"])],
        install_hint: "npm install -g vscode-langservers-extracted",
    },
    ServerDefinition {
        id: "json",
        name: "JSON Language Server",
        languages: &["json"],
        candidates: &[("vscode-json-language-server", &["--stdio"])],
        install_hint: "npm install -g vscode-langservers-extracted",
    },
    ServerDefinition {
        id: "yaml",
        name: "YAML Language Server",
        languages: &["yaml"],
        candidates: &[("yaml-language-server", &["--stdio"])],
        install_hint: "npm install -g yaml-language-server",
    },
    ServerDefinition {
        id: "toml",
        name: "Taplo",
        languages: &["toml"],
        candidates: &[("taplo", &["lsp", "stdio"])],
        install_hint: "cargo install taplo-cli --features lsp",
    },
    ServerDefinition {
        id: "markdown",
        name: "Marksman",
        languages: &["markdown"],
        candidates: &[("marksman", &["server"])],
        install_hint: "brew install marksman",
    },
];

fn locate(program: &str, path: &str) -> Option<PathBuf> {
    which::which_in(program, Some(path), Path::new("/")).ok()
}

/// Looks every known server up in `path` (a `PATH` style list).
pub fn detect(path: &str) -> Vec<DetectedServer> {
    CATALOG
        .iter()
        .map(|definition| {
            let found = definition
                .candidates
                .iter()
                .find_map(|(program, args)| locate(program, path).map(|found| (found, *args)));
            DetectedServer {
                id: definition.id.into(),
                name: definition.name.into(),
                languages: definition.languages.iter().map(|l| l.to_string()).collect(),
                args: found
                    .as_ref()
                    .map(|(_, args)| args.iter().map(|a| a.to_string()).collect())
                    .unwrap_or_default(),
                command: found.map(|(path, _)| path.to_string_lossy().into_owned()),
                install_hint: definition.install_hint.into(),
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_language_has_at_most_one_server() {
        let mut seen = std::collections::HashSet::new();
        for definition in CATALOG {
            for language in definition.languages {
                assert!(seen.insert(language), "{language} is listed twice");
            }
        }
    }

    #[test]
    fn detection_uses_the_given_path() {
        assert!(
            detect("/nonexistent")
                .iter()
                .all(|server| server.command.is_none())
        );
    }
}

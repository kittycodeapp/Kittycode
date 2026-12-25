# Security

## Reporting a problem

Please report vulnerabilities privately, through *Security → Report a vulnerability* on the
repository's GitHub page, not in a public issue. There is no bounty, and no guaranteed response
time for a project of this size.

## What protects you

- **Workspace trust.** An untrusted folder gets no language server, debugger, task or Git hook.
  Starting a process is refused in Rust, whatever the interface asks. `core.fsmonitor` is always
  off, so that a repository cannot run a program just by being opened.
- **Content security policy.** The window runs only the application's own scripts.
- **Extensions** run in a Web Worker each. Network, storage, thread and messaging globals are
  removed before their code runs. What they may do is checked by the host and, for files, in
  Rust. An automated test tries to get around this from inside an extension.
- **The AI Agents view** starts an agent in a folder only once the folder is trusted. Which
  programs it looks for is fixed in the application, and it runs an installer only after the
  command has been shown and confirmed.

## The marketplace

- An extension is merged by a person before it is offered. The structure check and the AI review
  before that are aids: submitted code can be written to get past both.
- Anyone can send a repository link to the marketplace, without signing in. The publisher name is
  the repository owner's, and only a branch or tag of that repository is taken. It says whose code
  it is, not who sent it.
- The application installs only what the marketplace's index names, checks size, SHA-256, paths
  and manifest, and shows the permissions first. A `kittycode://` link alone installs nothing.
- The index and the packages are trusted as far as this repository's releases are: there are no
  signatures of their own.

## What it does not cover

- **The content security policy does not stop a worker from reaching Tauri's IPC address**
  (`connect-src` allows `ipc:`). The barrier for extensions is that the means to make a request
  are removed from the worker. Treat installing an extension like installing any program: the
  permissions limit the API, they are not a proof against a determined attacker who finds a gap
  in the web engine.
- **Updates** are installed only when their signature fits the key built into the application.
  Whoever holds that private key, or can publish releases of this repository with it, can run code
  on every installed copy.
- **A trusted folder can run code.** Trusting it allows its build scripts, tasks, debug
  configurations and language server plugins to run with your rights.
- **Language servers, debug adapters, Git and your shell** run with your rights and may use the
  network themselves.
- **AI agents** are the providers' programs, not part of KittyCode. They run with your rights, can
  read, change and run things, and send what they work on to their provider, under that provider's
  terms. Their installers are the providers' scripts, taken from the providers' addresses as they
  are at that moment.

## Known advisories

`npm audit` reports two issues in the DOMPurify copy that Monaco bundles (version 3.4.17 in Monaco
0.58). Both concern the `SAFE_FOR_TEMPLATES` option, which Monaco does not use. They will be
resolved by the next Monaco release that updates it.

## Distribution

Builds are signed ad hoc and not notarized. Do not turn off Gatekeeper or SIP to run software,
this one included.

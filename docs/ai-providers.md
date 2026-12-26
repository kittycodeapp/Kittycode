# AI agents

KittyCode has no AI of its own and no suggestions while you type. With the extension
*AI Agents* (`kittycode.ai-agents`) installed and enabled, a view in the side bar runs
the providers' own command-line agents: Claude Code, Codex, Copilot CLI, Cursor Agent and
Antigravity CLI.

## How it works

- The view is part of the application (`frontend/src/agents`), because extensions cannot
  contribute views or start programs. The extension has no code: its exact id,
  `kittycode.ai-agents`, is what shows the view.
- `agents_detect` looks for the programs in the `PATH` of your login shell and where their
  installers put them. The list of names is fixed in `commands/agents.rs`.
- Each agent runs in a terminal of its own inside the view. Signing in is the program's own
  command; KittyCode never handles a password or a token.
- *Connect* installs a missing program and then signs in. A status strip says what runs, because
  an installer can stay silent for minutes.
- Whether you are connected is what the program itself says (`claude auth status`,
  `codex login status`, `agent status --format json`, run in your home folder when the list is
  shown). Copilot and Antigravity have no such command, so the view does not claim it for them.
- Working in a folder asks for workspace trust first.
- An installer is the provider's command (`frontend/src/agents/catalog.ts`). It is shown, and runs
  only when confirmed.

## Rules for anything added later

- Off until the user sets it up. No default provider, no built-in key.
- Nothing is sent without an action by the user.
- Keys are kept in the system keychain, not in `settings.json`.
- Untrusted folders cannot configure or trigger a provider.

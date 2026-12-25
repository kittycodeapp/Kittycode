# AI Agents

Adds an **AI Agents** button to the bar on the left. The view behind it runs the providers' own
command-line agents beside your code:

| Agent | Program | Signs in with |
| --- | --- | --- |
| Claude | Claude Code (Anthropic) | your Claude account |
| ChatGPT | Codex (OpenAI) | your ChatGPT account |
| GitHub Copilot | Copilot CLI (GitHub) | your GitHub account |
| Cursor | Cursor Agent | your Cursor account |
| Gemini | Antigravity CLI (Google) | your Google account |

- **Install** shows the provider's install command and runs it only when you agree.
- **Sign in** and **Open** start the program. It talks to its provider directly; KittyCode never
  sees your password or what you send.
- An agent can read, change and run things in the open folder, so the folder has to be trusted.

The view is part of KittyCode. This extension only switches it on: it has no code of its own and
asks for no permissions. It does not add suggestions while you type.

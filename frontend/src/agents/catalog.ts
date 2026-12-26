/**
 * The agents the view offers. Each is the provider's own command-line program: it signs in with
 * the provider and talks to it, and KittyCode only runs it in a terminal. The commands are the
 * providers' (checked in December 2026). Installing, signing in and working start only when the
 * person clicks; showing the list also asks Claude, Codex and Cursor whether they are signed in.
 */
import { siClaude, siCursor, siGithubcopilot, siGooglegemini, type SimpleIcon } from 'simple-icons';

/** The extension that switches the agents on. The view itself is part of the application. */
export const AGENTS_EXTENSION = 'kittycode.ai-agents';

export const enabledIn = (installed: { id: string; enabled: boolean }[]): boolean =>
  installed.some((extension) => extension.id === AGENTS_EXTENSION && extension.enabled);

export type AgentId = 'claude' | 'codex' | 'copilot' | 'cursor' | 'antigravity';

export interface Agent {
  id: AgentId;
  name: string;
  /** The program's name and whose it is. */
  program: string;
  /** `null` where there is no logo to use. */
  icon: SimpleIcon | null;
  /** Arguments that sign in. */
  signIn: string[];
  account: string;
  install: { unix: string; windows: string };
  /** What the installer is given in its environment. */
  installEnv?: Record<string, string>;
}

export const AGENTS: Agent[] = [
  {
    id: 'claude',
    name: 'Claude',
    program: 'Claude Code by Anthropic',
    icon: siClaude,
    signIn: ['auth', 'login'],
    account: 'your Claude account',
    install: {
      unix: 'curl -fsSL https://claude.ai/install.sh | bash',
      windows: 'irm https://claude.ai/install.ps1 | iex',
    },
  },
  {
    id: 'codex',
    name: 'ChatGPT',
    program: 'Codex by OpenAI',
    icon: null,
    signIn: ['login'],
    account: 'your ChatGPT account',
    install: {
      unix: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh',
      windows: 'irm https://chatgpt.com/codex/install.ps1 | iex',
    },
    // Without it the installer ends by asking whether to start Codex, and waits for the answer:
    // the sign-in would not follow.
    installEnv: { CODEX_NON_INTERACTIVE: '1' },
  },
  {
    id: 'copilot',
    name: 'GitHub Copilot',
    program: 'Copilot CLI by GitHub',
    icon: siGithubcopilot,
    signIn: ['login'],
    account: 'your GitHub account',
    install: {
      unix: 'curl -fsSL https://gh.io/copilot-install | bash',
      windows: 'winget install GitHub.Copilot',
    },
  },
  {
    id: 'cursor',
    name: 'Cursor',
    program: 'Cursor Agent',
    icon: siCursor,
    signIn: ['login'],
    account: 'your Cursor account',
    install: {
      unix: 'curl https://cursor.com/install -fsS | bash',
      windows: "irm 'https://cursor.com/install?win32=true' | iex",
    },
  },
  {
    id: 'antigravity',
    name: 'Gemini',
    program: 'Antigravity CLI by Google',
    icon: siGooglegemini,
    signIn: ['login'],
    account: 'your Google account',
    install: {
      unix: 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
      windows: 'irm https://antigravity.google/cli/install.ps1 | iex',
    },
  },
];

export const agent = (id: AgentId): Agent => AGENTS.find((entry) => entry.id === id)!;

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/**
 * A line for the shell that runs the program found at `program`, by its full path.
 *
 * On Unix it runs in a login shell, whose configuration may set `PATH` anew. The folders the
 * program was found in are put in front again: an agent installed with npm needs the `node`
 * beside it. On Windows the bare name would pick a `.ps1` file first, which PowerShell may
 * refuse to run, and the terminal's `PATH` is kept as it is given.
 */
export function commandLine(
  program: string,
  args: string[],
  windows: boolean,
  path: string,
): string {
  const run = windows
    ? [`& '${program.replaceAll("'", "''")}'`]
    : [`/usr/bin/env PATH=${quote(path)}:"$PATH"`, quote(program)];
  return [...run, ...args].join(' ');
}

/**
 * A line that runs an installer's `command`. On Unix the folders that are searched for the
 * programs are added at the end of `PATH`: a login shell may set it anew, and an installer that
 * does not find its target folder there asks whether to change the shell's configuration and
 * waits for the answer.
 */
export function installLine(command: string, windows: boolean, path: string): string {
  return windows
    ? command
    : `/usr/bin/env PATH="$PATH":${quote(path)} /bin/sh -c ${quote(command)}`;
}

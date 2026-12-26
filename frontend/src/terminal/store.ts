/** Terminal sessions: one xterm instance per backend shell, grouped into tabs with splits. */
import { readText, writeText } from '@tauri-apps/plugin-clipboard-manager';
import { openUrl } from '@tauri-apps/plugin-opener';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import { create } from 'zustand';
import { api, type TerminalOptions } from '../ipc';
import { setting, useSettings } from '../settings/store';
import { showView } from '../state/layout';
import { reportError } from '../state/ui';
import { useWorkspace } from '../state/workspace';
import { currentTheme, themeApplied } from '../themes/apply';
import { loadFont } from '../lib/fonts';
import { os } from '../lib/os';
import { basename, fromNative } from '../lib/paths';

export interface Session {
  id: string;
  title: string;
  cwd: string | undefined;
  term: Terminal;
  fit: FitAddon;
  search: SearchAddon;
  /** The element xterm draws into; it is moved between containers as views change. */
  element: HTMLDivElement;
  backend: number | null;
  exited: boolean;
}

export interface TerminalTab {
  id: string;
  sessions: string[];
}

interface TerminalState {
  sessions: Record<string, Session>;
  tabs: TerminalTab[];
  activeTab: string | null;
  activeSession: string | null;
  finding: boolean;
}

export const useTerminals = create<TerminalState>(() => ({
  sessions: {},
  tabs: [],
  activeTab: null,
  activeSession: null,
  finding: false,
}));

let counter = 0;

function xtermTheme() {
  const theme = currentTheme();
  const { selection, ...colors } = theme.terminal;
  // A clear background cannot also color the letter under a block cursor.
  const cursorAccent = colors.background.length > 7 ? theme.colors.bg : colors.background;
  return { ...colors, cursorAccent, selectionBackground: selection };
}

function xtermOptions() {
  return {
    fontFamily: setting.string('terminal.fontFamily'),
    fontSize: setting.number('terminal.fontSize'),
    scrollback: setting.number('terminal.scrollback'),
    cursorStyle: setting.string('terminal.cursorStyle') as 'bar' | 'block' | 'underline',
    cursorBlink: setting.boolean('terminal.cursorBlink'),
    theme: xtermTheme(),
  };
}

export interface NewTerminal {
  /** Runs this command in the shell instead of starting an interactive one. */
  command?: string;
  cwd?: string;
  title?: string;
  env?: Record<string, string>;
  /** Adds the terminal beside the active one. */
  split?: boolean;
  /** Called once when the process ends. */
  onExit?: (code: number | null) => void;
  /** Shown as the first line, so that the terminal says what runs before the program does. */
  echo?: string;
  /** Called whenever the process prints something. */
  onOutput?: () => void;
}

export function newTerminal(options: NewTerminal = {}): Promise<Session> {
  showView('terminal');
  return createSession(options, (state, id) => {
    const tabs = [...state.tabs];
    const current = tabs.findIndex((t) => t.id === state.activeTab);
    let activeTab = state.activeTab;
    if (options.split && current >= 0) {
      tabs[current] = { ...tabs[current]!, sessions: [...tabs[current]!.sessions, id] };
    } else {
      activeTab = `tab-${id}`;
      tabs.push({ id: activeTab, sessions: [id] });
    }
    return { tabs, activeTab, activeSession: id };
  });
}

/**
 * Starts a shell. `place` puts it into the list of terminals; without it the terminal belongs to
 * whoever asked, which shows its element itself.
 */
export async function createSession(
  options: NewTerminal,
  place?: (state: TerminalState, id: string) => Partial<TerminalState>,
): Promise<Session> {
  // Fonts must be there before xterm measures its cells. `document.fonts.ready` is not enough:
  // it resolves at once for a font that nothing has asked for yet.
  await loadFont(setting.string('terminal.fontFamily'));
  const id = `t${++counter}`;
  const openLink = (_event: MouseEvent, url: string) => void openUrl(url).catch(reportError);
  const element = document.createElement('div');
  element.className = 'terminal-host';
  const term = new Terminal({
    ...xtermOptions(),
    allowProposedApi: true,
    // For glass themes; xterm cannot change this once the terminal is open.
    allowTransparency: true,
    macOptionIsMeta: false,
    // Links that a program marks as such, as Claude does with its sign-in link. xterm's own way
    // of opening them does nothing in this window. It only hands over http and https.
    linkHandler: { activate: openLink },
  });
  const fit = new FitAddon();
  const search = new SearchAddon();
  term.loadAddon(fit);
  term.loadAddon(search);
  term.loadAddon(new WebLinksAddon(openLink));

  const cwd = options.cwd ?? useWorkspace.getState().roots[0];
  // Tasks and build commands are written for PowerShell on Windows, whichever shell is chosen
  // for typing.
  const fixed = os() === 'windows' && options.command !== undefined;
  const shell = fixed ? undefined : setting.string('terminal.shell') || undefined;
  const session: Session = {
    id,
    title: options.title ?? basename(fromNative(shell ?? 'shell')).replace(/\.exe$/i, ''),
    cwd,
    term,
    fit,
    search,
    element,
    backend: null,
    exited: false,
  };

  useTerminals.setState((state) => ({
    sessions: { ...state.sessions, [id]: session },
    ...place?.(state, id),
  }));

  if (options.echo) term.write(`\x1b[2m$ ${options.echo}\x1b[0m\r\n`);

  const spawn: TerminalOptions = {
    shell,
    command: options.command,
    cwd,
    env: options.env,
    cols: 100,
    rows: 24,
  };
  // Typing can start before the shell has: keep that input until it can be sent.
  let early = '';
  const send = (data: string) => void api.terminal.write(session.backend!, data).catch(reportError);
  term.onData((data) => {
    if (session.exited) return;
    if (session.backend === null) early += data;
    else send(data);
  });
  try {
    session.backend = await api.terminal.spawn(
      spawn,
      (data) => {
        options.onOutput?.();
        // Acknowledging after xterm has processed the data throttles runaway programs.
        term.write(data, () => {
          if (session.backend !== null)
            void api.terminal.ack(session.backend, data.byteLength).catch(() => {});
        });
      },
      (code) => {
        session.exited = true;
        options.onExit?.(code);
        // A task keeps its output visible; a shell that was left with `exit` closes.
        if (options.command || (code !== 0 && code !== null))
          term.write(`\r\n\x1b[2m[process exited with code ${code ?? 'unknown'}]\x1b[0m\r\n`);
        else closeSession(id);
      },
    );
    if (early && !session.exited) send(early);
    term.onResize(({ cols, rows }) => {
      if (!session.exited) void api.terminal.resize(session.backend!, cols, rows).catch(() => {});
    });
    // The view may have been laid out while the shell was starting.
    void api.terminal.resize(session.backend, term.cols, term.rows).catch(() => {});
  } catch (error) {
    reportError(error, 'Could not start the terminal');
    closeSession(id);
    options.onExit?.(null);
  }
  term.onTitleChange((title) => {
    if (options.title || !title) return;
    session.title = title;
    useTerminals.setState((s) => ({ sessions: { ...s.sessions } }));
  });
  term.onSelectionChange(() => {
    if (setting.boolean('terminal.copyOnSelection') && term.hasSelection())
      void writeText(term.getSelection()).catch(reportError);
  });
  return session;
}

export function closeSession(id: string): void {
  const session = useTerminals.getState().sessions[id];
  if (!session) return;
  if (session.backend !== null && !session.exited)
    void api.terminal.kill(session.backend).catch(() => {});
  session.term.dispose();
  session.element.remove();
  useTerminals.setState((state) => {
    const sessions = { ...state.sessions };
    delete sessions[id];
    const index = state.tabs.findIndex((t) => t.sessions.includes(id));
    const tabs = state.tabs
      .map((t) => ({ ...t, sessions: t.sessions.filter((s) => s !== id) }))
      .filter((t) => t.sessions.length);
    let { activeTab, activeSession } = state;
    if (!tabs.some((t) => t.id === activeTab)) activeTab = (tabs[index] ?? tabs.at(-1))?.id ?? null;
    if (activeSession === id)
      activeSession = tabs.find((t) => t.id === activeTab)?.sessions.at(-1) ?? null;
    return { sessions, tabs, activeTab, activeSession, finding: state.finding && !!activeSession };
  });
}

export function activeSession(): Session | undefined {
  const { sessions, activeSession } = useTerminals.getState();
  return activeSession ? sessions[activeSession] : undefined;
}

/** The terminal that has the keyboard, which may be one outside the list, or else the active one. */
function focusedSession(): Session | undefined {
  const focused = document.activeElement;
  return (
    Object.values(useTerminals.getState().sessions).find((s) => s.element.contains(focused)) ??
    activeSession()
  );
}

export async function copySelection(): Promise<void> {
  const selection = focusedSession()?.term.getSelection();
  if (selection) await writeText(selection);
}

export async function pasteClipboard(): Promise<void> {
  const session = focusedSession();
  if (session) session.term.paste(await readText());
}

export function initTerminals(): void {
  const restyle = () => {
    const options = xtermOptions();
    for (const session of Object.values(useTerminals.getState().sessions)) {
      Object.assign(session.term.options, options);
      if (session.element.isConnected && session.element.clientWidth) session.fit.fit();
    }
  };
  useSettings.subscribe(restyle);
  themeApplied.on(restyle);
}

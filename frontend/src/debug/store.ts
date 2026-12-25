/** Debugging state shared by the views and the editor, and the actions that drive it. */
import * as monaco from 'monaco-editor';
import { create } from 'zustand';
import { adapterFor, serverPort, type AdapterId, type LaunchConfig } from '../dap/adapters';
import { DebugSession } from '../dap/session';
import type {
  BreakpointSpec,
  BreakpointState,
  Capabilities,
  ExceptionFilter,
  Scope,
  StackFrame,
  Thread,
  Variable,
} from '../dap/types';
import { openFile, saveDoc } from '../editor/actions';
import { allDocuments, documentSaved, isDirty } from '../editor/documents';
import { activeTab, useTabs } from '../editor/tabs';
import { api, type DetectedAdapter } from '../ipc';
import { errorMessage } from '../lib/errors';
import { join } from '../lib/paths';
import { setting } from '../settings/store';
import { showView } from '../state/layout';
import { log } from '../state/output';
import { notify, reportError } from '../state/ui';
import {
  requestTrust,
  trustChanged,
  useWorkspace,
  workspaceClosing,
  workspaceOpened,
} from '../state/workspace';
import { closeSession, newTerminal } from '../terminal/store';
import { startProcess } from '../transport/process';
import type { Transport } from '../transport/transport';
import { createFromTemplate, readIfPresent } from '../lib/files';
import { taskCommand } from '../tasks/run';
import { defaultConfigurations, parseLaunchFile, substitute, LAUNCH_TEMPLATE } from './config';

export type DebugStatus = 'inactive' | 'starting' | 'running' | 'stopped';

export interface Breakpoint extends BreakpointSpec {
  path: string;
  /** What the adapter said about it in the running session. */
  state?: BreakpointState;
}

export interface Watch {
  expression: string;
  result?: Variable;
  error?: string;
}

export interface ConsoleEntry {
  id: number;
  kind: 'stdout' | 'stderr' | 'console' | 'input' | 'result' | 'error';
  text: string;
  variable?: Variable;
}

interface DebugState {
  status: DebugStatus;
  configs: LaunchConfig[];
  /** Set when the configurations come from a file, which is then offered for editing. */
  configFile: string | null;
  configError: string | null;
  selected: string | null;
  threads: Thread[];
  threadId: number | null;
  frames: StackFrame[];
  frameId: number | null;
  scopes: Scope[];
  /** Variables already fetched, by their reference. Cleared whenever execution moves. */
  children: Record<number, Variable[]>;
  /** Expanded rows, by their path of names, so that they stay open between stops. */
  expanded: Record<string, boolean>;
  stoppedReason: string | null;
  watches: Watch[];
  breakpoints: Breakpoint[];
  console: ConsoleEntry[];
  filters: ExceptionFilter[];
  /** Chosen exception filters per adapter; unset adapters use their defaults. */
  enabledFilters: Partial<Record<AdapterId, string[]>>;
}

export const useDebug = create<DebugState>(() => ({
  status: 'inactive',
  configs: [],
  configFile: null,
  configError: null,
  selected: null,
  threads: [],
  threadId: null,
  frames: [],
  frameId: null,
  scopes: [],
  children: {},
  expanded: {},
  stoppedReason: null,
  watches: [],
  breakpoints: [],
  console: [],
  filters: [],
  enabledFilters: {},
}));

export const isDebugging = () => useDebug.getState().status !== 'inactive';

let session: DebugSession | null = null;
let lastConfig: LaunchConfig | null = null;
let consoleId = 0;
const CONSOLE_LIMIT = 3000;

export function addConsole(kind: ConsoleEntry['kind'], text: string, variable?: Variable): void {
  useDebug.setState((s) => ({
    console: [...s.console, { id: ++consoleId, kind, text, variable }].slice(-CONSOLE_LIMIT),
  }));
}

export const clearConsole = () => useDebug.setState({ console: [] });

/* ---------- configurations ---------- */

const LAUNCH_FILES = ['.kittycode/launch.json', '.vscode/launch.json'];

export function activeFilePath(): string | null {
  return activeTab()?.path ?? null;
}

/** The configuration F5 starts: the chosen one, or the first while that one is not offered. */
export function activeConfiguration(
  configs: LaunchConfig[],
  selected: string | null,
): LaunchConfig | null {
  return configs.find((c) => c.name === selected) ?? configs[0] ?? null;
}

let reads = 0;

export async function loadConfigurations() {
  const own = ++reads;
  const [root] = useWorkspace.getState().roots;
  let configs: LaunchConfig[] = [];
  let configFile: string | null = null;
  let configError: string | null = null;
  try {
    for (const name of root ? LAUNCH_FILES : []) {
      const path = join(root!, name);
      const text = await readIfPresent(path);
      if (text === null) continue;
      configFile = path;
      configs = parseLaunchFile(text);
      break;
    }
    if (!configFile)
      configs = defaultConfigurations({
        cargoToml: root ? await readIfPresent(join(root, 'Cargo.toml')) : null,
        activeFile: activeFilePath(),
      });
  } catch (error) {
    configError = errorMessage(error);
  }
  const found = { configs, configFile, configError };
  // A slow, older read must not replace the result of a newer one. The choice is left alone:
  // some configurations are only offered while a matching file is open.
  if (own === reads) useDebug.setState(found);
  return found;
}

/** Creates `launch.json` with an example if there is none, and opens it. */
export async function editConfigurations(): Promise<void> {
  const [root] = useWorkspace.getState().roots;
  if (!root) return notify('Open a folder first.', 'info');
  const configFile = useDebug.getState().configFile ?? join(root, LAUNCH_FILES[0]!);
  await createFromTemplate(configFile, LAUNCH_TEMPLATE);
  await openFile(configFile);
  await loadConfigurations();
}

/* ---------- breakpoints ---------- */

const stateKey = () => `debug:${[...useWorkspace.getState().roots].sort().join('|')}`;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function persist(): void {
  clearTimeout(saveTimer);
  const key = stateKey();
  const { breakpoints, watches, selected, enabledFilters } = useDebug.getState();
  const value = JSON.stringify({
    breakpoints: breakpoints.map(({ state: _, ...b }) => b),
    watches: watches.map((w) => w.expression),
    selected,
    enabledFilters,
  });
  saveTimer = setTimeout(() => void api.kvSet(key, value).catch(console.warn), 300);
}

async function restore(): Promise<void> {
  const saved = await api.kvGet(stateKey());
  const data = saved ? (JSON.parse(saved) as Record<string, never>) : {};
  useDebug.setState({
    breakpoints: (data.breakpoints as Breakpoint[] | undefined) ?? [],
    watches: ((data.watches as string[] | undefined) ?? []).map((expression) => ({ expression })),
    selected: (data.selected as string | undefined) ?? null,
    enabledFilters: (data.enabledFilters as DebugState['enabledFilters'] | undefined) ?? {},
  });
}

const byFile = () => {
  const files = new Map<string, Breakpoint[]>();
  for (const b of useDebug.getState().breakpoints)
    files.set(b.path, [...(files.get(b.path) ?? []), b]);
  return files;
};

function applyStates(path: string, states: Map<number, BreakpointState>): void {
  useDebug.setState((s) => ({
    breakpoints: s.breakpoints.map((b) =>
      b.path === path ? { ...b, state: states.get(b.line) } : b,
    ),
  }));
}

/** Sends the breakpoints of one file to the running session. */
async function syncFile(path: string): Promise<void> {
  if (!session || useDebug.getState().status === 'starting') return;
  applyStates(path, await session.setBreakpoints(path, byFile().get(path) ?? []));
}

export function setBreakpoints(path: string, breakpoints: Breakpoint[]): void {
  useDebug.setState((s) => ({
    breakpoints: [...s.breakpoints.filter((b) => b.path !== path), ...breakpoints].sort(
      (a, b) => a.path.localeCompare(b.path) || a.line - b.line,
    ),
  }));
  persist();
  syncFile(path).catch(reportError);
}

export const breakpointAt = (path: string, line: number) =>
  useDebug.getState().breakpoints.find((b) => b.path === path && b.line === line);

export function updateBreakpoint(
  path: string,
  line: number,
  change: Partial<BreakpointSpec> | null,
): void {
  const list = byFile().get(path) ?? [];
  const existing = list.find((b) => b.line === line);
  const others = list.filter((b) => b.line !== line);
  setBreakpoints(
    path,
    change === null
      ? others
      : [...others, { path, line, enabled: true, ...existing, ...change, state: undefined }],
  );
}

export function toggleBreakpoint(path: string, line: number): void {
  updateBreakpoint(path, line, breakpointAt(path, line) ? null : {});
}

export function removeAllBreakpoints(): void {
  for (const path of byFile().keys()) setBreakpoints(path, []);
}

/* ---------- exception filters ---------- */

function chosenFilters(adapter: AdapterId, caps: Capabilities): string[] {
  const chosen = useDebug.getState().enabledFilters[adapter];
  const offered = caps.exceptionBreakpointFilters ?? [];
  if (chosen) return offered.filter((f) => chosen.includes(f.filter)).map((f) => f.filter);
  const uncaught = setting.boolean('debug.breakOnUncaught');
  return offered
    .filter((f) => (f.filter === 'uncaught' ? uncaught : f.default))
    .map((f) => f.filter);
}

export function toggleFilter(filter: string): void {
  if (!session) return;
  const { adapter } = session;
  const current = chosenFilters(adapter, session.capabilities);
  const next = current.includes(filter)
    ? current.filter((f) => f !== filter)
    : [...current, filter];
  useDebug.setState((s) => ({ enabledFilters: { ...s.enabledFilters, [adapter]: next } }));
  persist();
  session.setExceptionFilters(next).catch(reportError);
}

export function enabledExceptionFilters(): string[] {
  return session ? chosenFilters(session.adapter, session.capabilities) : [];
}

/* ---------- running ---------- */

const resetExecution = () => ({
  threads: [],
  frames: [],
  frameId: null,
  scopes: [],
  children: {},
  stoppedReason: null,
});

async function findAdapter(
  config: LaunchConfig,
  explicit: boolean,
): Promise<[DetectedAdapter, string]> {
  const id = adapterFor(config.type);
  if (!id) throw new Error(`Unknown debugger type "${config.type}".`);
  const adapters = await api.dapDetect();
  const wanted = adapters.find((a) => a.id === id)!;
  if (wanted.command) return [wanted, config.type];
  // Offered configurations can use whichever native debugger this machine has.
  const gdb = adapters.find((a) => a.id === 'gdb');
  if (!explicit && id === 'lldb' && gdb?.command) return [gdb, 'gdb'];
  throw new Error(`${wanted.name} is not installed. ${wanted.installHint}`);
}

/** Identifies the current start attempt. Stopping and starting make older ones obsolete. */
let attempt = 0;
/** The last build: its terminal is replaced by the next one. */
let build: { terminal: string | null; cancel: () => void } | null = null;

/** Runs a build command in a terminal and waits for it to finish. */
async function runBeforeLaunch(
  command: string,
  cwd: string,
  title = command.split(' ')[0]!,
  env?: Record<string, string>,
): Promise<void> {
  if (build?.terminal) closeSession(build.terminal);
  const own = { terminal: null as string | null, cancel: () => {} };
  build = own;
  const code = await new Promise<number | null>((resolve, reject) => {
    let cancelled = false;
    own.cancel = () => {
      cancelled = true;
      if (own.terminal) closeSession(own.terminal);
      resolve(null);
    };
    newTerminal({ command, cwd, env, title, onExit: resolve })
      .then((terminal) => {
        own.terminal = terminal.id;
        // Stopped while the terminal was still opening.
        if (cancelled) closeSession(terminal.id);
      })
      .catch(reject);
  });
  // A finished build stays visible when debugging is stopped later.
  own.cancel = () => {};
  if (code !== 0) throw new Error(`"${command}" failed. See the terminal for details.`);
}

export async function startDebugging(config?: LaunchConfig): Promise<void> {
  if (session || useDebug.getState().status !== 'inactive') return;
  const [root] = useWorkspace.getState().roots;
  if (!root) return notify('Open a folder to debug.', 'info');
  if (!(await requestTrust())) return;

  const found = await loadConfigurations();
  if (found.configError) return notify(found.configError, 'error');
  const chosen = config ?? activeConfiguration(found.configs, useDebug.getState().selected);
  if (!chosen) {
    showView('debug');
    notify('There is nothing to debug yet. Create a configuration in launch.json.', 'info', [
      { label: 'Create launch.json', run: () => void editConfigurations().catch(reportError) },
    ]);
    return;
  }
  lastConfig = chosen;
  const own = ++attempt;
  const cancelled = () => own !== attempt;
  useDebug.setState({ status: 'starting', ...resetExecution(), filters: [] });
  if (setting.boolean('debug.openViewOnStart')) showView('debug');
  try {
    // The debugger should run what is on screen.
    for (const doc of allDocuments())
      if (doc.path && isDirty(doc.key) && !(await saveDoc(doc)))
        return finish('Starting was cancelled.');
    const context = { workspaceFolder: root, file: activeFilePath() };
    const id = adapterFor(chosen.type);
    const port = id ? serverPort(id, substitute(chosen, context)) : null;
    // A program that serves the protocol itself needs no adapter.
    const [adapter, type] =
      port === null ? await findAdapter(chosen, found.configFile !== null) : [null, chosen.type];
    const resolved = substitute({ ...chosen, type }, context);
    // Looked up before anything runs, so that a wrong name is reported right away.
    const task =
      chosen.preLaunchTask === undefined ? null : await taskCommand(String(chosen.preLaunchTask));
    if (cancelled()) return;
    if (task) await runBeforeLaunch(task.line, task.cwd, task.label, task.env);
    if (cancelled()) return;
    if (resolved.preLaunchCommand) await runBeforeLaunch(resolved.preLaunchCommand, root);
    if (cancelled()) return;

    showView('debugConsole');
    addConsole('console', `Starting "${chosen.name}"${adapter ? ` with ${adapter.name}` : ''}\n`);
    const cwd = resolved.cwd ?? root;
    const transport = await startProcess(
      adapter
        ? {
            command: adapter.command!,
            args: adapter.args,
            cwd,
            transport: adapter.transport as 'stdio' | 'tcp',
          }
        : { command: '', args: [], transport: 'connect', port: port! },
      (line) => log('Debug adapter', line),
    );
    if (cancelled()) return transport.close();
    await runSession(transport, resolved, cwd);
  } catch (error) {
    if (cancelled()) return;
    closeAdapter();
    finish();
    addConsole('error', `${errorMessage(error)}\n`);
    reportError(error, 'Debugging did not start');
  }
}

async function runSession(transport: Transport, config: LaunchConfig, cwd: string): Promise<void> {
  const current: DebugSession = new DebugSession(transport, {
    config,
    cwd,
    stopOnEntry: setting.boolean('debug.stopOnEntry'),
    exceptionFilters: (caps: Capabilities): string[] => chosenFilters(current.adapter, caps),
    breakpoints: byFile,
    events: {
      stopped: ({ reason, description, text, threadId }) => {
        if (session !== current) return;
        void showStop(threadId, description ?? reason, text).catch(reportError);
      },
      continued: () => {
        if (session !== current) return;
        useDebug.setState({ status: 'running', ...resetExecution() });
      },
      output: ({ category, output }) => {
        const kind = category === 'stderr' || category === 'stdout' ? category : 'console';
        addConsole(kind, output);
      },
      breakpointChanged: applyStates,
      ended: (code) => {
        if (session !== current) return;
        finish(code === null ? 'Debugging ended.' : `The program exited with code ${code}.`);
      },
    },
  });
  session = current;
  // Says why when an adapter goes away on its own, with its exit code.
  current.client.on<string>('$closed', (reason) => log('Debug adapter', reason));
  if (setting.boolean('advanced.logProtocol'))
    current.client.trace = (direction, message) =>
      log('Debug protocol', `${direction} ${message.slice(0, 2000)}`);
  await current.start();
  if (session !== current) return;
  useDebug.setState((s) => ({
    status: s.status === 'starting' ? 'running' : s.status,
    filters: current.capabilities.exceptionBreakpointFilters ?? [],
  }));
  // States of the breakpoints set during startup.
  for (const path of byFile().keys()) await syncFile(path);
}

function closeAdapter(): void {
  session?.client.close();
}

function finish(message?: string): void {
  session = null;
  useDebug.setState((s) => ({
    status: 'inactive',
    ...resetExecution(),
    threadId: null,
    breakpoints: s.breakpoints.map(({ state: _, ...b }) => b),
  }));
  if (message) addConsole('console', `${message}\n`);
}

export async function stopDebugging(): Promise<void> {
  // Whatever is still starting up stops here.
  attempt++;
  build?.cancel();
  const current = session;
  if (!current) {
    // Cancels a start that is still building.
    if (useDebug.getState().status === 'starting') finish('Starting was cancelled.');
    return;
  }
  await current.stop();
  if (session === current) finish('Debugging stopped.');
}

export async function restartDebugging(): Promise<void> {
  const config = lastConfig;
  await stopDebugging();
  if (config) await startDebugging(config);
}

type Step = 'continue' | 'stepOver' | 'stepInto' | 'stepOut' | 'pause';

export async function control(step: Step): Promise<void> {
  if (!session) return;
  if (step !== 'pause' && useDebug.getState().status !== 'stopped') return;
  await session[step]();
}

/* ---------- inspecting ---------- */

async function showStop(threadId: number, reason: string, text?: string): Promise<void> {
  const current = session!;
  useDebug.setState({
    status: 'stopped',
    threadId,
    ...resetExecution(),
    stoppedReason: text ? `${reason}: ${text}` : reason,
  });
  const [threads, frames] = await Promise.all([current.threads(), current.stackTrace(threadId)]);
  if (session !== current || useDebug.getState().status !== 'stopped') return;
  useDebug.setState({ threads, frames });
  const top = frames.find((f) => f.source?.path) ?? frames[0];
  if (top) await selectFrame(top.id);
}

export async function selectThread(threadId: number): Promise<void> {
  if (!session) return;
  session.threadId = threadId;
  const frames = await session.stackTrace(threadId);
  useDebug.setState({ threadId, frames, frameId: null, scopes: [], children: {} });
  if (frames[0]) await selectFrame(frames[0].id);
}

export async function selectFrame(frameId: number): Promise<void> {
  const current = session;
  if (!current) return;
  useDebug.setState({ frameId, scopes: [], children: {} });
  const frame = useDebug.getState().frames.find((f) => f.id === frameId);
  if (frame?.source?.path && (await api.stamp(frame.source.path)))
    await openFile(frame.source.path, { line: frame.line, column: frame.column });
  const scopes = await current.scopes(frameId);
  if (useDebug.getState().frameId !== frameId) return;
  useDebug.setState({ scopes });
  // Cheap scopes open by themselves, as do rows the user had open before.
  await Promise.all(
    scopes
      .filter((scope) => isScopeOpen(scope, useDebug.getState().expanded))
      .map((scope) => loadChildren(scope.variablesReference)),
  );
  await refreshWatches();
}

/** Registers are rarely wanted and long, although some adapters call them cheap. */
export function isScopeOpen(scope: Scope, expanded: Record<string, boolean>): boolean {
  const registers = scope.presentationHint === 'registers' || scope.name === 'Registers';
  return expanded[scope.name] ?? (!scope.expensive && !registers);
}

export async function loadChildren(reference: number): Promise<void> {
  if (!session || !reference) return;
  const list = await session.variables(reference);
  useDebug.setState((s) => ({ children: { ...s.children, [reference]: list } }));
}

export function setExpanded(path: string, open: boolean): void {
  useDebug.setState((s) => ({ expanded: { ...s.expanded, [path]: open } }));
}

export async function refreshWatches(): Promise<void> {
  const current = session;
  const { watches, frameId, status } = useDebug.getState();
  if (!current || status !== 'stopped') return;
  const results = await Promise.all(
    watches.map(async ({ expression }): Promise<Watch> => {
      try {
        const result = await current.evaluate(expression, frameId ?? undefined, 'watch');
        return { expression, result };
      } catch (error) {
        return { expression, error: errorMessage(error) };
      }
    }),
  );
  useDebug.setState({ watches: results });
}

export function setWatches(expressions: string[]): void {
  useDebug.setState({ watches: expressions.map((expression) => ({ expression })) });
  persist();
  refreshWatches().catch(reportError);
}

export async function evaluateInConsole(expression: string): Promise<void> {
  addConsole('input', expression);
  if (!session) return addConsole('error', 'There is no debug session.');
  try {
    const result = await session.evaluate(
      expression,
      useDebug.getState().frameId ?? undefined,
      'repl',
    );
    addConsole('result', result.value, result);
  } catch (error) {
    addConsole('error', errorMessage(error));
  }
}

/** The value shown when hovering over an expression while stopped. */
export async function hoverValue(expression: string): Promise<Variable | null> {
  const { status, frameId } = useDebug.getState();
  if (!session || status !== 'stopped' || !session.capabilities.supportsEvaluateForHovers)
    return null;
  return session.evaluate(expression, frameId ?? undefined, 'hover').catch(() => null);
}

export function selectConfiguration(name: string): void {
  useDebug.setState({ selected: name });
  persist();
}

export function currentFrameLocation(): { uri: string; line: number; top: boolean } | null {
  const { frames, frameId } = useDebug.getState();
  const index = frames.findIndex((f) => f.id === frameId);
  const frame = frames[index];
  return frame?.source?.path
    ? { uri: monaco.Uri.file(frame.source.path).toString(), line: frame.line, top: index === 0 }
    : null;
}

export async function initDebugger(): Promise<void> {
  workspaceClosing.on(() => void stopDebugging().catch(reportError));
  trustChanged.on((trusted) => {
    if (!trusted) void stopDebugging().catch(reportError);
  });
  workspaceOpened.on(() => {
    void restore()
      .then(loadConfigurations)
      .catch((error: unknown) => console.warn('debug state not restored', error));
  });
  // Offered configurations depend on the active file, those of a file on its contents.
  let previous = activeFilePath();
  useTabs.subscribe(() => {
    const path = activeFilePath();
    if (path === previous) return;
    previous = path;
    if (!useDebug.getState().configFile) void loadConfigurations().catch(console.warn);
  });
  documentSaved.on((doc) => {
    if (doc.path?.endsWith('/launch.json')) void loadConfigurations().catch(console.warn);
  });
}

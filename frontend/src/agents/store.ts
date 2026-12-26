/** Which agents are installed, and what runs in the view. */
import { create } from 'zustand';
import { api, type DetectedAgents } from '../ipc';
import { useExtensions } from '../extensions/store';
import { getCommand, registerCommands } from '../commands/registry';
import { os } from '../lib/os';
import { basename, fromNative } from '../lib/paths';
import { setting, useSettings } from '../settings/store';
import { showView } from '../state/layout';
import { confirm, notify, reportError } from '../state/ui';
import { requestTrust, useWorkspace } from '../state/workspace';
import { closeSession, createSession, useTerminals } from '../terminal/store';
import { agent, commandLine, enabledIn, type AgentId, installLine } from './catalog';

export type Task = 'work' | 'signIn' | 'install';

export interface Run {
  task: Task;
  /** The terminal it runs in. */
  session: string;
  /** `undefined` while it runs, else the exit code. */
  exit?: number | null;
  startedAt: number;
}

interface AgentsState {
  found: DetectedAgents | null;
  checking: boolean;
  runs: Partial<Record<AgentId, Run>>;
  /** The agent whose terminal fills the view; `null` shows the list. */
  shown: AgentId | null;
  /** What each program says about being signed in: `null` where it cannot say, nothing while asked. */
  connected: Partial<Record<AgentId, boolean | null>>;
}

export const useAgents = create<AgentsState>(() => ({
  found: null,
  checking: false,
  runs: {},
  shown: null,
  connected: {},
}));

/** When each agent's program last printed something. */
const heard = new Map<AgentId, number>();
export const lastHeard = (id: AgentId): number | undefined => heard.get(id);

export async function detect(fresh: boolean): Promise<void> {
  useAgents.setState({ checking: true });
  try {
    const found = await api.agentsDetect(fresh);
    useAgents.setState({ found });
    for (const id of Object.keys(found.programs) as AgentId[]) void check(id);
  } catch (error) {
    reportError(error, 'Could not look for the agents');
  } finally {
    useAgents.setState({ checking: false });
  }
}

/** Which question about an agent is the newest: an older answer is out of date. */
const asked = new Map<AgentId, number>();

/** Asks the program whether it is signed in. */
export async function check(id: AgentId): Promise<void> {
  const question = (asked.get(id) ?? 0) + 1;
  asked.set(id, question);
  const connected = await api.agentsSignedIn(id).catch(() => null);
  if (asked.get(id) !== question) return;
  useAgents.setState((state) => ({ connected: { ...state.connected, [id]: connected } }));
}

/** Drops what is known, for while a sign-in changes it. */
function forget(id: AgentId): void {
  asked.set(id, (asked.get(id) ?? 0) + 1);
  useAgents.setState((state) => ({ connected: { ...state.connected, [id]: undefined } }));
}

function change(id: AgentId, run: Run | undefined): void {
  useAgents.setState((state) => ({ runs: { ...state.runs, [id]: run } }));
}

export function stop(id: AgentId): void {
  const run = useAgents.getState().runs[id];
  if (!run) return;
  change(id, undefined);
  closeSession(run.session);
  // A stopped sign-in may or may not have got through.
  if (run.task === 'signIn') void check(id);
}

/** Agents whose terminal is being started: a second click must not start a second one. */
const starting = new Set<AgentId>();

/** Runs one thing for an agent in a terminal of the view, in place of what ran for it before. */
async function start(
  id: AgentId,
  task: Task,
  command: string,
  cwd: string,
  echo: string,
  env: Record<string, string> = {},
): Promise<void> {
  const { found } = useAgents.getState();
  if (!found || starting.has(id)) return;
  starting.add(id);
  stop(id);
  let started = '';
  let ended: { code: number | null } | null = null;
  const finish = (code: number | null) => {
    const run = useAgents.getState().runs[id];
    // Stopped or replaced meanwhile.
    if (run?.session !== started) return;
    // Before the run is marked as over, so that the view knows the looking has begun.
    if (task === 'install' && code === 0) void installed(id, started);
    if (task === 'signIn') forget(id);
    change(id, { ...run, exit: code });
    if (task !== 'install') void check(id);
  };
  heard.delete(id);
  const session = await createSession({
    command,
    echo,
    onOutput: () => heard.set(id, Date.now()),
    cwd,
    title: agent(id).name,
    env: { ...env, PATH: found.path },
    onExit: (code) => (started ? finish(code) : (ended = { code })),
  }).finally(() => starting.delete(id));
  // It could not be started; that has been reported.
  if (!useTerminals.getState().sessions[session.id]) return;
  started = session.id;
  if (task === 'signIn') forget(id);
  change(id, { task, session: started, startedAt: Date.now() });
  useAgents.setState({ shown: id });
  // It may have ended before its id was known here.
  if (ended) finish((ended as { code: number | null }).code);
}

/** Starts the agent in the open folder. It reads and changes files there, so it needs trust. */
export async function work(id: AgentId): Promise<void> {
  const program = useAgents.getState().found?.programs[id];
  if (!program) return;
  const root = useWorkspace.getState().roots[0];
  if (!root) return notify('Open a folder first: the agent works in it.', 'info');
  if (!(await requestTrust())) return;
  const { path } = useAgents.getState().found!;
  const line = commandLine(program, [], os() === 'windows', path);
  await start(id, 'work', line, root, fileName(program));
}

export async function signIn(id: AgentId): Promise<void> {
  const { found } = useAgents.getState();
  const program = found?.programs[id];
  const args = agent(id).signIn;
  if (!program) return;
  // Not in the project's folder: signing in has no business with its files.
  const line = commandLine(program, args, os() === 'windows', found.path);
  await start(id, 'signIn', line, found.home, [fileName(program), ...args].join(' '));
}

const fileName = (path: string) => basename(fromNative(path)).replace(/\.(exe|cmd|ps1)$/i, '');

/** Installs the program if it is missing, then signs in. */
export async function connect(id: AgentId): Promise<void> {
  if (useAgents.getState().found?.programs[id]) await signIn(id);
  else await install(id);
}

/** Looks for what an installer put there and goes on to the sign-in. */
async function installed(id: AgentId, session: string): Promise<void> {
  await detect(true);
  // Unless the person has stopped or replaced it meanwhile.
  if (useAgents.getState().runs[id]?.session !== session) return;
  if (useAgents.getState().found?.programs[id]) await signIn(id);
}

export async function install(id: AgentId): Promise<void> {
  const { found } = useAgents.getState();
  if (!found) return;
  const { name, program, install: commands, installEnv, account } = agent(id);
  const command = os() === 'windows' ? commands.windows : commands.unix;
  const agreed = await confirm(
    `Install ${name}?`,
    `This runs the installer of ${program} in a terminal:\n\n${command}\n\n` +
      `After that you sign in with ${account}.`,
    'Install',
  );
  if (!agreed) return;
  const line = installLine(command, os() === 'windows', found.path);
  await start(id, 'install', line, found.home, command, installEnv);
}

/** The command that opens the view exists only while the view does. */
export function initAgents(): void {
  let remove: (() => void) | null = null;
  const follow = () => {
    const enabled =
      enabledIn(useExtensions.getState().installed) && setting.boolean('extensions.enabled');
    if (enabled && !remove && !getCommand('workbench.view.agents'))
      remove = registerCommands([
        {
          id: 'workbench.view.agents',
          title: 'Show AI Agents',
          category: 'View',
          run: () => showView('agents'),
        },
      ]);
    else if (!enabled && remove) {
      remove();
      remove = null;
      for (const id of Object.keys(useAgents.getState().runs) as AgentId[]) stop(id);
      useAgents.setState({ shown: null });
    }
  };
  useExtensions.subscribe(follow);
  useSettings.subscribe(follow);
  follow();
}

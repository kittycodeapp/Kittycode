/** Which agents are installed, and what runs in the view. */
import { create } from 'zustand';
import { api, type DetectedAgents } from '../ipc';
import { useExtensions } from '../extensions/store';
import { getCommand, registerCommands } from '../commands/registry';
import { os } from '../lib/os';
import { setting, useSettings } from '../settings/store';
import { showView } from '../state/layout';
import { confirm, notify, reportError } from '../state/ui';
import { requestTrust, useWorkspace } from '../state/workspace';
import { closeSession, createSession, useTerminals } from '../terminal/store';
import { agent, commandLine, enabledIn, type AgentId } from './catalog';

export type Task = 'work' | 'signIn' | 'install';

export interface Run {
  task: Task;
  /** The terminal it runs in. */
  session: string;
  /** `undefined` while it runs, else the exit code. */
  exit?: number | null;
}

interface AgentsState {
  found: DetectedAgents | null;
  checking: boolean;
  runs: Partial<Record<AgentId, Run>>;
  /** The agent whose terminal fills the view; `null` shows the list. */
  shown: AgentId | null;
}

export const useAgents = create<AgentsState>(() => ({
  found: null,
  checking: false,
  runs: {},
  shown: null,
}));

export async function detect(fresh: boolean): Promise<void> {
  useAgents.setState({ checking: true });
  try {
    useAgents.setState({ found: await api.agentsDetect(fresh) });
  } catch (error) {
    reportError(error, 'Could not look for the agents');
  } finally {
    useAgents.setState({ checking: false });
  }
}

function change(id: AgentId, run: Run | undefined): void {
  useAgents.setState((state) => ({ runs: { ...state.runs, [id]: run } }));
}

export function stop(id: AgentId): void {
  const run = useAgents.getState().runs[id];
  if (!run) return;
  change(id, undefined);
  closeSession(run.session);
}

/** Agents whose terminal is being started: a second click must not start a second one. */
const starting = new Set<AgentId>();

/** Runs one thing for an agent in a terminal of the view, in place of what ran for it before. */
async function start(id: AgentId, task: Task, command: string, cwd: string): Promise<void> {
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
    if (task === 'install' && code === 0) void detect(true);
    change(id, { ...run, exit: code });
  };
  const session = await createSession({
    command,
    cwd,
    title: agent(id).name,
    env: { PATH: found.path },
    onExit: (code) => (started ? finish(code) : (ended = { code })),
  }).finally(() => starting.delete(id));
  // It could not be started; that has been reported.
  if (!useTerminals.getState().sessions[session.id]) return;
  started = session.id;
  change(id, { task, session: started });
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
  await start(id, 'work', commandLine(program, [], os() === 'windows', path), root);
}

export async function signIn(id: AgentId): Promise<void> {
  const { found } = useAgents.getState();
  const program = found?.programs[id];
  const args = agent(id).signIn;
  if (!program || !args) return;
  // Not in the project's folder: signing in has no business with its files.
  const line = commandLine(program, args, os() === 'windows', found.path);
  await start(id, 'signIn', line, found.home);
}

export async function install(id: AgentId): Promise<void> {
  const { found } = useAgents.getState();
  if (!found) return;
  const { name, program, install: commands } = agent(id);
  const command = os() === 'windows' ? commands.windows : commands.unix;
  const agreed = await confirm(
    `Install ${name}?`,
    `This runs the installer of ${program} in a terminal:\n\n${command}`,
    'Install',
  );
  if (agreed) await start(id, 'install', command, found.home);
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

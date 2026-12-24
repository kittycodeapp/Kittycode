/** Collects the project's tasks and runs them in terminals of their own. */
import { activeTab } from '../editor/tabs';
import { api } from '../ipc';
import { useKeymap } from '../commands/service';
import { createFromTemplate, readIfPresent } from '../lib/files';
import { join } from '../lib/paths';
import { openFile } from '../editor/actions';
import { notify, quickPick } from '../state/ui';
import { requestTrust, useWorkspace } from '../state/workspace';
import { closeSession, newTerminal, useTerminals } from '../terminal/store';
import {
  cargoTasks,
  commandLine,
  findTask,
  groupTasks,
  npmTasks,
  parseTasksFile,
  TASKS_TEMPLATE,
  type CommandLine,
  type Task,
  type TaskGroup,
} from './config';

const TASK_FILES = ['.purrsmith/tasks.json', '.vscode/tasks.json'];
const LOCKS = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
] as const;

export async function loadTasks(): Promise<Task[]> {
  const [root] = useWorkspace.getState().roots;
  if (!root) return [];
  const tasks: Task[] = [];
  for (const name of TASK_FILES) {
    const text = await readIfPresent(join(root, name));
    if (text === null) continue;
    tasks.push(...parseTasksFile(text, useKeymap.getState().platform));
    break;
  }
  const packageJson = await readIfPresent(join(root, 'package.json'));
  if (packageJson !== null) {
    let manager = 'npm';
    for (const [lock, name] of LOCKS) if (await api.stamp(join(root, lock))) manager = name;
    tasks.push(...npmTasks(packageJson, manager));
  }
  if (await api.stamp(join(root, 'Cargo.toml'))) tasks.push(...cargoTasks());
  return tasks;
}

function context() {
  const [root] = useWorkspace.getState().roots;
  if (!root) throw new Error('Open a folder first.');
  return { workspaceFolder: root, file: activeTab()?.path ?? null };
}

/** The command of the task a debug configuration wants to run first. */
export async function taskCommand(name: string): Promise<CommandLine & { label: string }> {
  const task = findTask(await loadTasks(), name);
  return { label: task.label, ...commandLine(task, context()) };
}

/** The terminals of the tasks that were run, by label. */
const terminals = new Map<string, { id: string; running: boolean }>();

export async function runTask(task: Task): Promise<void> {
  const { line, cwd, env } = commandLine(task, context());
  // Running a task runs code from the folder.
  if (!(await requestTrust())) return;
  const previous = terminals.get(task.label);
  if (previous && useTerminals.getState().sessions[previous.id]) {
    if (previous.running) return notify(`"${task.label}" is still running.`, 'info');
    closeSession(previous.id);
  }
  const entry = { id: '', running: true };
  terminals.set(task.label, entry);
  const session = await newTerminal({
    command: line,
    cwd,
    env,
    title: task.label,
    onExit: (code) => {
      entry.running = false;
      if (code !== 0 && code !== null)
        notify(`Task "${task.label}" failed (exit ${code}).`, 'error');
    },
  });
  entry.id = session.id;
}

async function pick(tasks: Task[], title: string): Promise<void> {
  if (!tasks.length) return notify('This folder has no tasks.', 'info');
  const chosen = await quickPick(
    title,
    tasks.map((task, index) => ({
      id: String(index),
      label: task.label,
      detail: task.unsupported ? `not supported: ${task.unsupported}` : task.source,
    })),
  );
  if (chosen) await runTask(tasks[Number(chosen)]!);
}

export async function pickAndRunTask(): Promise<void> {
  context();
  await pick(await loadTasks(), 'Run task');
}

export async function runGroup(group: TaskGroup): Promise<void> {
  context();
  const tasks = await loadTasks();
  const members = groupTasks(tasks, group);
  if (members.length === 1) return runTask(members[0]!);
  await pick(members.length ? members : tasks, `Run ${group} task`);
}

/** Creates `tasks.json` with an example if there is none, and opens it. */
export async function editTasks(): Promise<void> {
  const { workspaceFolder } = context();
  const [preferred, other] = TASK_FILES.map((name) => join(workspaceFolder, name));
  const existing =
    (await api.stamp(preferred!)) || !(await api.stamp(other!)) ? preferred! : other!;
  await createFromTemplate(existing, TASKS_TEMPLATE);
  await openFile(existing);
}

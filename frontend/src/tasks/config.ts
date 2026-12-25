/**
 * Tasks: what `tasks.json` (the common subset of VS Code's format), `package.json` scripts and
 * Cargo offer, and the shell command line each stands for.
 */
import { parse, printParseErrorCode, type ParseError } from 'jsonc-parser';
import { substitute, type VariableContext } from '../debug/config';
import { os } from '../lib/os';
import { isAbsolute } from '../lib/paths';

export type TaskGroup = 'build' | 'test';

export interface Task {
  label: string;
  source: 'tasks.json' | 'npm' | 'cargo';
  /** For shell tasks a whole command line, otherwise the program. */
  command: string;
  args: string[];
  /** Whether `command` is a command line or a single program name. */
  shell: boolean;
  cwd?: string;
  env: Record<string, string>;
  group?: TaskGroup;
  isDefault: boolean;
  /** What the task asks for that would make running it do the wrong thing. */
  unsupported?: string;
}

type Raw = Record<string, unknown>;

const record = (value: unknown): Raw =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {};

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap((item) => {
        // VS Code also allows `{ "value": …, "quoting": … }`.
        const text = typeof item === 'string' ? item : record(item).value;
        return typeof text === 'string' ? [text] : [];
      })
    : [];

function groupOf(value: unknown): Pick<Task, 'group' | 'isDefault'> {
  const kind = typeof value === 'string' ? value : record(value).kind;
  return {
    group: kind === 'build' || kind === 'test' ? kind : undefined,
    isDefault: record(value).isDefault === true,
  };
}

function fromEntry(entry: Raw, platform: 'mac' | 'other'): Task | null {
  // Settings for one platform replace the general ones.
  const own = platform === 'mac' ? 'osx' : os() === 'windows' ? 'windows' : 'linux';
  const task: Raw = { ...entry, ...record(entry[own]) };
  const type = typeof task.type === 'string' ? task.type : 'shell';
  const options = record(task.options);
  let command = typeof task.command === 'string' ? task.command : '';
  let args = strings(task.args);
  let shell = type === 'shell';
  let unsupported: string | undefined;

  if (type === 'npm') {
    const script = typeof task.script === 'string' ? task.script : '';
    command = script ? 'npm' : '';
    args = script ? ['run', script] : [];
  } else if (type === 'cargo') {
    args = command ? [command, ...args] : [];
    command = command ? 'cargo' : '';
  } else if (type !== 'shell' && type !== 'process') unsupported = `the task type "${type}"`;
  if (type === 'npm' || type === 'cargo') shell = false;

  if (task.dependsOn !== undefined) unsupported = '"dependsOn"';
  else if (task.isBackground === true) unsupported = 'a background task';
  else if (options.shell !== undefined) unsupported = 'a custom shell';

  const label =
    typeof task.label === 'string'
      ? task.label
      : type === 'npm'
        ? `npm: ${args[1] ?? ''}`
        : `${command} ${args[0] ?? ''}`.trim();
  if (!label || (!command && !unsupported)) return null;

  const cwd = typeof options.cwd === 'string' ? options.cwd : undefined;
  const path = type === 'npm' && typeof task.path === 'string' ? task.path : undefined;
  return {
    label,
    source: 'tasks.json',
    command,
    args,
    shell,
    cwd: cwd ?? path,
    env: Object.fromEntries(
      Object.entries(record(options.env)).filter(
        (e): e is [string, string] => typeof e[1] === 'string',
      ),
    ),
    ...groupOf(task.group),
    unsupported,
  };
}

export function parseTasksFile(text: string, platform: 'mac' | 'other'): Task[] {
  const errors: ParseError[] = [];
  const file = parse(text, errors, { allowTrailingComma: true }) as unknown;
  if (errors.length)
    throw new Error(
      `tasks.json is not valid: ${printParseErrorCode(errors[0]!.error)} at offset ${errors[0]!.offset}`,
    );
  const list = record(file).tasks;
  return (Array.isArray(list) ? list : []).flatMap(
    (entry) => fromEntry(record(entry), platform) ?? [],
  );
}

const detected = (
  source: Task['source'],
  label: string,
  command: string,
  args: string[],
  group?: TaskGroup,
): Task => ({ label, source, command, args, shell: false, env: {}, group, isDefault: false });

export function npmTasks(packageJson: string, manager: string): Task[] {
  let scripts: Raw;
  try {
    scripts = record(record(JSON.parse(packageJson)).scripts);
  } catch {
    return [];
  }
  return Object.keys(scripts).map((name) =>
    detected(
      'npm',
      `npm: ${name}`,
      manager,
      ['run', name],
      name === 'build' || name === 'test' ? name : undefined,
    ),
  );
}

export function cargoTasks(): Task[] {
  const groups: Record<string, TaskGroup> = { build: 'build', check: 'build', test: 'test' };
  return ['build', 'run', 'test', 'check', 'clippy'].map((name) =>
    detected('cargo', `cargo ${name}`, 'cargo', [name], groups[name]),
  );
}

/**
 * Quotes a word so that the shell passes it on unchanged: a POSIX shell, or PowerShell on
 * Windows.
 */
export function quote(word: string): string {
  if (os() === 'windows')
    // PowerShell gives more characters a meaning, and splits `-a.b` in two.
    return /^(\w[\w:\\/.-]*|--?[\w-]+)$/.test(word) ? word : `'${word.replaceAll("'", "''")}'`;
  return /^[\w./:=@%+,-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`;
}

export interface CommandLine {
  line: string;
  cwd: string;
  env: Record<string, string>;
}

export function commandLine(task: Task, context: VariableContext): CommandLine {
  if (task.unsupported)
    throw new Error(
      `The task "${task.label}" uses ${task.unsupported}, which is not supported yet.`,
    );
  const resolve = <T>(value: T) => substitute(value, context, { keepUnknown: true });
  const command = resolve(task.command);
  // In PowerShell the bare name would pick npm's script file, which Windows refuses to run by
  // default; the `.cmd` beside it does the same.
  const runner =
    os() === 'windows' && /^(npm|pnpm|yarn)$/.test(command) ? `${command}.cmd` : command;
  let program = task.shell ? command : quote(runner);
  // PowerShell only runs a quoted program name after `&`.
  if (os() === 'windows' && !task.shell && program !== runner) program = `& ${program}`;
  const line = [program, ...resolve(task.args).map(quote)].join(' ');
  const cwd = resolve(task.cwd ?? context.workspaceFolder);
  return {
    line,
    cwd: isAbsolute(cwd) ? cwd : `${context.workspaceFolder}/${cwd}`,
    env: resolve(task.env),
  };
}

/** The tasks of a group that the group's command should run: the marked default, or all. */
export function groupTasks(tasks: Task[], group: TaskGroup): Task[] {
  const members = tasks.filter((t) => t.group === group);
  const marked = members.filter((t) => t.isDefault);
  if (marked.length) return marked;
  // What the project wrote down counts more than what was detected.
  const written = members.filter((t) => t.source === 'tasks.json');
  return written.length ? written : members;
}

/** Finds the task a `preLaunchTask` names. */
export function findTask(tasks: Task[], name: string): Task {
  if (name === '${defaultBuildTask}') {
    const [only, ...more] = groupTasks(tasks, 'build');
    if (only && !more.length) return only;
    throw new Error('Mark one build task as the default in tasks.json.');
  }
  const wanted = name.replace(/^rust: /, '');
  const task = tasks.find((t) => t.label === name) ?? tasks.find((t) => t.label === wanted);
  if (!task) throw new Error(`There is no task named "${name}".`);
  return task;
}

export const TASKS_TEMPLATE = `{
  // Tasks of this project. Scripts from package.json and Cargo commands are offered as well.
  "version": "2.0.0",
  "tasks": [
    {
      "label": "Say hello",
      "type": "shell",
      "command": "echo",
      "args": ["hello from \${workspaceFolderBasename}"],
      "group": { "kind": "build", "isDefault": true }
    }
  ]
}
`;

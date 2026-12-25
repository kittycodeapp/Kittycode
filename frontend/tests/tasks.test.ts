import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  cargoTasks,
  commandLine,
  findTask,
  groupTasks,
  npmTasks,
  parseTasksFile,
  quote,
  TASKS_TEMPLATE,
} from '../src/tasks/config';

const context = { workspaceFolder: '/work/demo', file: "/work/demo/src/it's here.rs" };
const file = (...tasks: object[]) => parseTasksFile(JSON.stringify({ tasks }), 'other');

describe('tasks', () => {
  // The POSIX shell is not on Windows; `paths.test.ts` covers quoting for PowerShell.
  it.skipIf(process.platform === 'win32')('quotes words so that a shell passes them on', () => {
    const words = ['plain', 'two words', "it's", '$(touch x)', 'a;b', '*', '', '-n', '"q"'];
    const script = `printf '%s\\n' ${words.map(quote).join(' ')}`;
    expect(execFileSync('/bin/sh', ['-c', script]).toString()).toBe(`${words.join('\n')}\n`);
  });

  it('builds the command line with variables, folders and environment', () => {
    const [task] = file({
      label: 'lint',
      type: 'shell',
      command: 'lint --cache ${HOME}/cache',
      args: ['${file}', { value: '${relativeFile}', quoting: 'strong' }],
      options: { cwd: 'web', env: { ROOT: '${workspaceFolder}', NUMBER: 1 } },
    });
    expect(commandLine(task!, context)).toEqual({
      // Unknown names are the shell's business.
      line: `lint --cache \${HOME}/cache '/work/demo/src/it'\\''s here.rs' 'src/it'\\''s here.rs'`,
      cwd: '/work/demo/web',
      env: { ROOT: '/work/demo' },
    });
  });

  it('treats process, npm and cargo tasks as programs with arguments', () => {
    const lines = file(
      { label: 'p', type: 'process', command: '/opt/my tool', args: ['a b'] },
      { type: 'npm', script: 'build', path: 'web' },
      { type: 'cargo', command: 'build', args: ['--release'] },
    ).map((task) => [task.label, commandLine(task, context).line]);
    expect(lines).toEqual([
      ['p', `'/opt/my tool' 'a b'`],
      ['npm: build', 'npm run build'],
      ['cargo build', 'cargo build --release'],
    ]);
  });

  it('uses the settings for this platform', () => {
    const entry = { label: 'o', command: 'xdg-open', osx: { command: 'open' } };
    expect(parseTasksFile(JSON.stringify({ tasks: [entry] }), 'mac')[0]!.command).toBe('open');
    expect(file(entry)[0]!.command).toBe('xdg-open');
  });

  it('refuses what it would run wrongly', () => {
    const tasks = file(
      { label: 'a', command: 'x', dependsOn: 'b' },
      { label: 'b', command: 'x', isBackground: true },
      { label: 'c', type: 'gulp' },
      { label: 'd', command: 'echo ${env:HOME}' },
    );
    for (const task of tasks) expect(() => commandLine(task, context)).toThrow(/not supported/);
    expect(tasks).toHaveLength(4);
  });

  it('never runs an npm script name as shell code', () => {
    const [task] = npmTasks(JSON.stringify({ scripts: { 'a; rm -rf ~': 'x' } }), 'npm');
    expect(commandLine(task!, context).line).toBe(`npm run 'a; rm -rf ~'`);
    expect(npmTasks('not json', 'npm')).toEqual([]);
  });

  it('finds the default build task and the one a debugger names', () => {
    const own = file(
      { label: 'mine', command: 'make', group: { kind: 'build', isDefault: true } },
      { label: 'other', command: 'make other', group: 'build' },
    );
    const all = [...own, ...cargoTasks()];
    expect(groupTasks(all, 'build').map((t) => t.label)).toEqual(['mine']);
    expect(groupTasks(cargoTasks(), 'build').map((t) => t.label)).toEqual([
      'cargo build',
      'cargo check',
    ]);
    expect(findTask(all, '${defaultBuildTask}').label).toBe('mine');
    expect(findTask(all, 'rust: cargo build').label).toBe('cargo build');
    expect(() => findTask(all, 'missing')).toThrow('no task named');
    expect(() => findTask(cargoTasks(), '${defaultBuildTask}')).toThrow('default');
  });

  it('offers a template that it can read itself', () => {
    const [task] = parseTasksFile(TASKS_TEMPLATE, 'other');
    expect(commandLine(task!, context).line).toBe(`echo 'hello from demo'`);
  });
});

/** The debug session against the real debug adapters installed on this machine. */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { serverPort, type LaunchConfig } from '../src/dap/adapters';
import { DebugSession, type SessionEvents } from '../src/dap/session';
import type { BreakpointSpec, Capabilities } from '../src/dap/types';
import type { Transport } from '../src/transport/transport';
import { discard, processTransport, socketTransport } from './helpers/process-transport';

const works = (command: string, args: string[]) => {
  try {
    execFileSync(command, args, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

const RUST = `fn add(a: u32, b: u32) -> u32 {
    let sum = a + b;
    sum
}

fn main() {
    let mut total = 0;
    for i in 0..3 {
        total = add(total, i);
    }
    println!("total {total}");
}
`;

const PYTHON = `def add(a, b):
    total = a + b
    return total


def main():
    total = 0
    for i in range(3):
        total = add(total, i)
    print("total", total)


main()
`;

interface Case {
  name: string;
  available: boolean;
  command: string;
  args: string[];
  type: string;
  file: string;
  source: string;
  build?: (dir: string, file: string) => string;
  /** The line inside `add` and the line in the loop that calls it. */
  inside: number;
  call: number;
}

const rustc = (dir: string, file: string) => {
  const output = join(dir, 'demo');
  execFileSync('rustc', ['-g', '-o', output, file]);
  return output;
};

// Being on the PATH is not enough: on Windows it may lack the libraries it was built with.
const lldb = ['lldb-dap', 'lldb-dap-18'].find((c) => works(c, ['--help']));

const CASES: Case[] = [
  {
    name: 'lldb-dap',
    available: !!lldb,
    command: lldb ?? 'lldb-dap',
    args: [],
    type: 'lldb',
    file: 'main.rs',
    source: RUST,
    build: rustc,
    inside: 2,
    call: 9,
  },
  {
    name: 'gdb',
    // Rust on Windows builds for MSVC, whose debug information GDB cannot read.
    available:
      process.platform !== 'win32' && works('gdb', ['--batch', '--interpreter=dap', '-ex', 'quit']),
    command: 'gdb',
    args: ['--interpreter=dap'],
    type: 'gdb',
    file: 'main.rs',
    source: RUST,
    build: rustc,
    inside: 2,
    call: 9,
  },
  {
    name: 'debugpy',
    available: works('python3', ['-c', 'import debugpy']),
    command: 'python3',
    args: ['-m', 'debugpy.adapter'],
    type: 'debugpy',
    file: 'main.py',
    source: PYTHON,
    inside: 2,
    call: 9,
  },
];

describe.each(CASES)('$name', (adapter) => {
  describe.skipIf(!adapter.available)('with the real adapter', () => {
    let dir: string;
    let path: string;
    let program: string;

    beforeAll(() => {
      dir = mkdtempSync(join(tmpdir(), 'kittycode-dap-'));
      path = join(dir, adapter.file);
      writeFileSync(path, adapter.source);
      program = adapter.build ? adapter.build(dir, path) : path;
    }, 60_000);
    afterAll(() => discard(dir));

    /** A session whose stops can be awaited one after the other. */
    function start(breakpoints: BreakpointSpec[], extra: Partial<LaunchConfig> = {}) {
      const stops: { reason: string }[] = [];
      let wake = () => {};
      let output = '';
      let exit: number | null | undefined;
      const events: SessionEvents = {
        stopped: (info) => {
          stops.push(info);
          wake();
        },
        output: (event) => {
          output += event.output;
        },
        ended: (code) => {
          exit = code;
          wake();
        },
      };
      const session = new DebugSession(processTransport(adapter.command, adapter.args, dir), {
        config: { name: 'test', type: adapter.type, request: 'launch', program, ...extra },
        cwd: dir,
        stopOnEntry: false,
        exceptionFilters: (caps: Capabilities) =>
          (caps.exceptionBreakpointFilters ?? []).filter((f) => f.default).map((f) => f.filter),
        breakpoints: () => new Map([[path, breakpoints]]),
        events,
      });
      if (process.env.DAP_TRACE)
        session.client.trace = (direction, message) =>
          process.stderr.write(`${direction} ${message.slice(0, 300)}\n`);
      const next = async () => {
        while (!stops.length && exit === undefined)
          await new Promise<void>((resolve) => (wake = resolve));
        return stops.shift();
      };
      return { session, next, output: () => output, exit: () => exit };
    }

    const value = async (session: DebugSession, name: string) => {
      const [frame] = await session.stackTrace(session.threadId!);
      for (const scope of await session.scopes(frame!.id)) {
        if (scope.expensive) continue;
        const found = (await session.variables(scope.variablesReference)).find(
          (v) => v.name === name,
        );
        if (found) return found.value;
      }
      return undefined;
    };

    const line = async (session: DebugSession) =>
      (await session.stackTrace(session.threadId!))[0]!.line;

    it('stops at a breakpoint, inspects, steps and runs to the end', async () => {
      const run = start([{ line: adapter.inside, enabled: true }]);
      await run.session.start();

      expect((await run.next())?.reason).toContain('breakpoint');
      const frames = await run.session.stackTrace(run.session.threadId!);
      expect(frames[0]!.line).toBe(adapter.inside);
      expect(frames[0]!.name).toContain('add');
      expect(frames[1]!.line).toBe(adapter.call);
      expect(await value(run.session, 'a')).toContain('0');
      expect((await run.session.evaluate('a + b', frames[0]!.id, 'watch')).value).toContain('0');

      await run.session.stepOut();
      await run.next();
      expect(await line(run.session)).toBe(adapter.call);
      await run.session.stepInto();
      await run.next();
      await run.session.stepOver();
      await run.next();
      expect(await line(run.session)).toBeGreaterThan(1);

      // Without breakpoints the program runs to its end.
      await run.session.setBreakpoints(path, []);
      await run.session.continue();
      expect(await run.next()).toBeUndefined();
      expect(run.exit()).toBe(0);
      // Output can follow the end of the session.
      await vi.waitFor(() => expect(run.output()).toContain('total 3'), 3000);
      // What an adapter prints while it shuts down is not the program's output.
      await new Promise((resolve) => setTimeout(resolve, 1500));
      expect(run.output()).not.toContain('exit_handlers');
    }, 60_000);

    it('honours a condition', async () => {
      const run = start([{ line: adapter.inside, enabled: true, condition: 'b == 2' }]);
      await run.session.start();
      await run.next();
      expect(await value(run.session, 'b')).toContain('2');
      await run.session.stop();
    }, 60_000);

    it('logs at a logpoint without stopping, or says that it cannot', async () => {
      const run = start([{ line: adapter.inside, enabled: true, logMessage: 'adding {b}' }]);
      await run.session.start();
      if (run.session.capabilities.supportsLogPoints) {
        expect(await run.next()).toBeUndefined();
        expect(run.output()).toContain('adding 2');
      } else {
        const states = await run.session.setBreakpoints(path, [
          { line: adapter.inside, enabled: true, logMessage: 'x' },
        ]);
        expect(states.get(adapter.inside)!.message).toContain('logpoints');
        await run.session.stop();
      }
    }, 60_000);
  });
});

describe('attaching', () => {
  const freePort = () =>
    new Promise<number>((resolve) => {
      const server = createServer().listen(0, '127.0.0.1', () => {
        const { port } = server.address() as AddressInfo;
        server.close(() => resolve(port));
      });
    });
  const alive = async (target: ChildProcess) => {
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(target.exitCode).toBeNull();
    expect(target.signalCode).toBeNull();
  };
  const attach = (
    transport: Transport,
    config: Omit<LaunchConfig, 'name' | 'request'>,
    events: SessionEvents = {},
    breakpoints = new Map<string, BreakpointSpec[]>(),
  ) =>
    new DebugSession(transport, {
      config: { name: 'attach', request: 'attach', ...config } as LaunchConfig,
      cwd: tmpdir(),
      stopOnEntry: false,
      exceptionFilters: () => [],
      breakpoints: () => breakpoints,
      events,
    });

  it.skipIf(!works('python3', ['-c', 'import debugpy']))(
    'connects to debugpy and leaves the program running when stopped',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'kittycode-attach-'));
      const path = join(dir, 'server.py');
      writeFileSync(
        path,
        'import time\nprint("ready", flush=True)\nfor i in range(600):\n    time.sleep(0.05)\n',
      );
      const port = await freePort();
      const target = spawn('python3', ['-m', 'debugpy', '--listen', `127.0.0.1:${port}`, path]);
      try {
        await new Promise((resolve) => target.stdout.once('data', resolve));
        let stopped = () => {};
        const hit = new Promise<void>((resolve) => (stopped = resolve));
        const config = { type: 'debugpy', connect: { host: '127.0.0.1', port } };
        expect(serverPort('debugpy', { ...config, name: 'a', request: 'attach' })).toBe(port);
        const session = attach(
          socketTransport(port),
          config,
          { stopped: () => stopped() },
          new Map([[path, [{ line: 4, enabled: true }]]]),
        );
        await session.start();
        await hit;
        await session.stop();
        await alive(target);
      } finally {
        target.kill('SIGKILL');
        await discard(dir);
      }
    },
    60_000,
  );

  it('lets an attached adapter leave by itself before killing it', async () => {
    const happened: string[] = [];
    let answer: (text: string) => void = () => {};
    let exit: (reason: string) => void = () => {};
    const transport: Transport = {
      send(text) {
        const { seq, command } = JSON.parse(text) as { seq: number; command: string };
        happened.push(command);
        const response = { type: 'response', request_seq: seq, command, success: true };
        answer(JSON.stringify({ seq, ...response }));
        // The adapter is still detaching when its answer arrives.
        setTimeout(() => {
          happened.push('exited');
          exit('the process exited');
        }, 100);
      },
      onMessage(listener) {
        answer = listener;
      },
      onClose(listener) {
        exit = listener;
      },
      close() {
        happened.push('killed');
      },
    };
    await attach(transport, { type: 'gdb', pid: 1 }).stop();
    expect(happened).toEqual(['disconnect', 'exited', 'killed']);
  });

  it.each([
    ['lldb', lldb, [] as string[]],
    ['gdb', works('gdb', ['--version']) ? 'gdb' : undefined, ['--interpreter=dap']],
  ])(
    '%s attaches by process id and leaves the program running when stopped',
    async (type, command, args) => {
      if (!command) return;
      const target = spawn('sleep', ['60']);
      try {
        const session = attach(processTransport(command, args, tmpdir()), {
          type,
          pid: target.pid,
        });
        await session.start();
        await session.stop();
        await alive(target);
      } finally {
        target.kill('SIGKILL');
      }
    },
    60_000,
  );

  it('refuses to connect to another computer', () => {
    expect(() =>
      serverPort('debugpy', {
        name: 'a',
        type: 'debugpy',
        request: 'attach',
        connect: { host: '10.0.0.5', port: 5678 },
      }),
    ).toThrow('this computer');
  });
});

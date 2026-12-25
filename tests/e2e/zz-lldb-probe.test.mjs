/** Temporary: which LLDB setup gets past `scopes` on this machine. */
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { it } from 'node:test';
import { createProject } from './harness.mjs';

const windows = process.platform === 'win32';

/** A short session like the application's. Says how far it got. */
function session(adapter, program, source, env) {
  return new Promise((resolve) => {
    const child = spawn(adapter, [], { env: { ...process.env, ...env } });
    let buffer = Buffer.alloc(0);
    let seq = 0;
    let stderr = '';
    let printed = '';
    let stops = 0;
    let frame;
    let threadId;
    const reached = [];
    const send = (command, args) => {
      const body = JSON.stringify({ seq: ++seq, type: 'request', command, arguments: args });
      child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
    };
    const note = (text) => {
      reached.push(text);
      console.log(`  ${text}`);
    };
    const handle = (m) => {
      if (m.type === 'response' && !m.success) note(`${m.command} refused: ${m.message}`);
      if (m.event === 'output') printed += m.body.output;
      if (m.event === 'exited') note(`exited ${m.body.exitCode}`);
      if (m.event === 'terminated') send('disconnect', { terminateDebuggee: true });
      if (m.event === 'initialized') {
        send('setBreakpoints', { source: { path: source }, breakpoints: [{ line: 6 }] });
        send('setExceptionBreakpoints', { filters: [] });
        send('configurationDone');
      }
      if (m.event === 'stopped') {
        threadId = m.body.threadId;
        note(`stopped: ${m.body.reason}`);
        send('stackTrace', { threadId, startFrame: 0, levels: 20 });
      }
      if (m.type !== 'response' || !m.success) return;
      if (m.command === 'initialize') {
        note(m.body.__lldb?.version ?? 'initialized');
        send('launch', { program, cwd: dirname(source), args: [], stopOnEntry: false });
      }
      if (m.command === 'stackTrace') {
        frame = m.body.stackFrames[0];
        note(`top frame ${frame.name}:${frame.line}`);
        send('scopes', { frameId: frame.id });
      }
      if (m.command === 'scopes') {
        note(
          `scopes ${m.body.scopes.map((s) => `${s.name}(${s.namedVariables ?? '?'})`).join(' ')}`,
        );
        send('variables', { variablesReference: m.body.scopes[0].variablesReference });
      }
      if (m.command === 'variables') {
        note(`locals ${m.body.variables.map((v) => `${v.name}=${v.value}`).join(' ')}`);
        send('evaluate', { expression: 'total + 41', frameId: frame.id, context: 'watch' });
      }
      if (m.command === 'evaluate') {
        note(`total + 41 = ${m.body.result}`);
        stops += 1;
        if (stops === 1) send('next', { threadId });
        else {
          send('setBreakpoints', { source: { path: source }, breakpoints: [] });
          send('continue', { threadId });
        }
      }
    };
    child.stdout.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        const head = buffer.indexOf('\r\n\r\n');
        if (head < 0) return;
        const length = Number(/Content-Length: (\d+)/.exec(buffer.subarray(0, head))[1]);
        if (buffer.length < head + 4 + length) return;
        const message = JSON.parse(buffer.subarray(head + 4, head + 4 + length));
        buffer = buffer.subarray(head + 4 + length);
        handle(message);
      }
    });
    child.stderr.on('data', (chunk) => (stderr += chunk));
    const timer = setTimeout(() => {
      note('timed out');
      child.kill();
    }, 60000);
    child.on('error', (error) => note(error.message));
    child.on('close', (code) => {
      clearTimeout(timer);
      note(`adapter ended with ${code}; program printed ${JSON.stringify(printed)}`);
      if (stderr) console.log(`  stderr: ${stderr.slice(-1500)}`);
      resolve(reached);
    });
    send('initialize', { adapterID: 'lldb', linesStartAt1: true, columnsStartAt1: true });
  });
}

const pythonOf = (adapter) => {
  try {
    const library = readFileSync(join(dirname(adapter), 'liblldb.dll')).toString('latin1');
    return [...new Set(library.match(/python3\d*\.dll/gi))].join(', ');
  } catch (error) {
    return error.message;
  }
};

it('probes LLDB', { timeout: 900000 }, async () => {
  const project = await realpath(await mkdtemp(join(tmpdir(), 'lldb-probe-')));
  await createProject(project);
  execFileSync('cargo', ['build'], { cwd: project, stdio: 'ignore' });
  const program = join(project, 'target/debug', windows ? 'demo.exe' : 'demo');
  const source = join(project, 'src/main.rs');
  const adapter = windows ? 'C:\\Program Files\\LLVM\\bin\\lldb-dap.exe' : 'lldb-dap-18';

  const variants = [['as installed', {}]];
  if (windows) {
    console.log(`liblldb.dll asks for ${pythonOf(adapter)}`);
    variants.push(['native PDB reader', { LLDB_USE_NATIVE_PDB_READER: '1' }]);
    variants.push(['DIA PDB reader', { LLDB_USE_NATIVE_PDB_READER: '0' }]);
  }
  for (const [name, env] of variants) {
    console.log(`--- LLDB probe, ${name} ---`);
    await session(adapter, program, source, env);
  }
  if (!windows) return;

  try {
    execFileSync('choco', ['upgrade', 'llvm', '-y', '--no-progress'], { stdio: 'inherit' });
  } catch (error) {
    console.log(`choco: ${error.message}`);
  }
  console.log(`liblldb.dll now asks for ${pythonOf(adapter)}`);
  for (const [name, env] of [
    ['newer LLVM', {}],
    ['newer LLVM, native PDB reader', { LLDB_USE_NATIVE_PDB_READER: '1' }],
  ]) {
    console.log(`--- LLDB probe, ${name} ---`);
    await session(adapter, program, source, env);
  }
});

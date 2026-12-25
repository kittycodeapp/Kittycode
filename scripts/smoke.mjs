/**
 * Starts a built or installed application and waits until its interface is usable:
 *   node scripts/smoke.mjs <path to the program>
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const program = process.argv[2];
if (!program) {
  console.error('usage: node scripts/smoke.mjs <program>');
  process.exit(2);
}

const home = await mkdtemp(join(tmpdir(), 'purrsmith-smoke-'));
const app = spawn(program, [], {
  env: { ...process.env, PURRSMITH_HOME: home, PURRSMITH_PERF: '1' },
  stdio: ['ignore', 'pipe', 'inherit'],
  // A group of its own: an AppImage starts the program as a child of itself.
  detached: process.platform !== 'win32',
});

const ready = new Promise((done, fail) => {
  const timer = setTimeout(() => fail(new Error('the interface did not become ready')), 90_000);
  let output = '';
  app.stdout.on('data', (data) => {
    output += data;
    const match = /ui ready after (\d+) ms/.exec(output);
    if (match) {
      clearTimeout(timer);
      done(Number(match[1]));
    }
  });
  app.on('error', fail);
  app.on('exit', (code) => fail(new Error(`it ended with code ${code} before it was ready`)));
});

try {
  console.log(`ready after ${await ready} ms`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  // The web view runs in processes of its own, which have to end before the folder can go.
  try {
    if (process.platform === 'win32')
      execFileSync('taskkill', ['/T', '/F', '/PID', String(app.pid)], { stdio: 'ignore' });
    else process.kill(-app.pid, 'SIGKILL');
  } catch {
    // Already gone.
  }
  await rm(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 }).catch(() => {});
}
// Nothing left behind by the application may keep this script waiting.
process.exit();

/**
 * Measures the release build on Linux: time until the interface is usable, memory of all its
 * processes, and CPU use while idle. Needs a display (Xvfb will do) and
 * `npx tauri build --no-bundle` first.
 *
 *   node scripts/measure.mjs [folder to open] [runs]
 */
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const folder = resolve(process.argv[2] ?? root);
const runs = Number(process.argv[3] ?? 5);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const read = (path) => {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
};

/** The process and everything it started: WebKit runs the page in processes of its own. */
function tree(pid) {
  const parents = new Map();
  for (const entry of readdirSync('/proc')) {
    const stat = /^\d+$/.test(entry) ? read(`/proc/${entry}/stat`) : '';
    if (stat)
      parents.set(Number(entry), Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]));
  }
  const members = [pid];
  for (let i = 0; i < members.length; i++)
    for (const [child, parent] of parents) if (parent === members[i]) members.push(child);
  return members;
}

/** Proportional set size: memory shared between processes is counted once. */
const megabytes = (pids) =>
  pids.reduce((sum, pid) => {
    const match = /^Pss:\s+(\d+) kB/m.exec(read(`/proc/${pid}/smaps_rollup`));
    return sum + (match ? Number(match[1]) / 1024 : 0);
  }, 0);

const cpuSeconds = (pids) =>
  pids.reduce((sum, pid) => {
    const stat = read(`/proc/${pid}/stat`);
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return sum + (stat ? (Number(fields[11]) + Number(fields[12])) / 100 : 0);
  }, 0);

async function measure() {
  const home = await mkdtemp(join(tmpdir(), 'purrsmith-perf-'));
  const app = spawn(join(root, 'target/release/purrsmith'), [folder], {
    env: { ...process.env, PURRSMITH_HOME: home, PURRSMITH_PERF: '1' },
    stdio: ['ignore', 'pipe', 'ignore'],
    detached: true,
  });
  try {
    const ready = await new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error('the interface did not become ready')), 30000);
      app.stdout.on('data', (data) => {
        const match = /ui ready after (\d+) ms/.exec(String(data));
        if (match) {
          clearTimeout(timer);
          done(Number(match[1]));
        }
      });
    });
    await sleep(8000);
    const pids = tree(app.pid);
    const memory = megabytes(pids);
    const before = cpuSeconds(pids);
    await sleep(10000);
    const idle = ((cpuSeconds(pids) - before) / 10) * 100;
    return { ready, memory, idle, processes: pids.length };
  } finally {
    process.kill(-app.pid, 'SIGKILL');
    await sleep(500);
    await rm(home, { recursive: true, force: true });
  }
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

const results = [];
for (let run = 1; run <= runs; run++) {
  const result = await measure();
  results.push(result);
  console.log(
    `run ${run}: ready ${result.ready} ms, ${result.memory.toFixed(0)} MB in ` +
      `${result.processes} processes, idle CPU ${result.idle.toFixed(1)} %`,
  );
}
console.log(
  `median: ready ${median(results.map((r) => r.ready))} ms, ` +
    `${median(results.map((r) => r.memory)).toFixed(0)} MB, ` +
    `idle CPU ${median(results.map((r) => r.idle)).toFixed(1)} %`,
);

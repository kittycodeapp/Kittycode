/** Starts tauri-driver with an isolated profile and a fresh demo project. */
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Driver } from './webdriver.mjs';

export const here = dirname(fileURLToPath(import.meta.url));
export const output = join(here, 'output');
// KITTYCODE_BINARY runs the tests against another build, an installed package say.
const windows = process.platform === 'win32';
export const binary =
  process.env.KITTYCODE_BINARY ??
  resolve(here, `../../target/debug/kittycode${windows ? '.exe' : ''}`);

const FILES = {
  'Cargo.toml': `[package]
name = "demo"
version = "0.1.0"
edition = "2024"

[dependencies]
`,
  'src/main.rs': `/// Adds up the squares of the first \`n\` numbers.
fn sum_of_squares(n: u32) -> u64 {
    let mut total = 0;
    for value in 1..=n {
        let square = u64::from(value) * u64::from(value);
        total += square;
    }
    total
}

#[derive(Debug)]
struct Cat {
    name: String,
    naps: u32,
}

fn main() {
    let cat = Cat {
        name: "Miso".into(),
        naps: 3,
    };
    println!("{} took {} naps", cat.name, cat.naps);
    println!("sum of squares: {}", sum_of_squares(10));
}
`,
  'web/app.ts': `export interface Cat {
  name: string;
  naps: number;
}

export function greet(cat: Cat): string {
  return \`\${cat.name} took \${cat.naps} naps\`;
}

console.log(greet({ name: 'Miso', naps: 3 }));
`,
  'scripts/stats.py': `def mean(values: list[float]) -> float:
    total = 0.0
    for value in values:
        total += value
    return total / len(values)


if __name__ == "__main__":
    naps = [3, 4, 5]
    result = mean(naps)
    print(f"mean naps: {result}")
`,
  'README.md': '# Demo\n\nA tiny project to try KittyCode with.\n',
  '.gitignore': '/target\n',
};

/** Retries an assertion until it holds or the time is up. */
export async function eventually(check, what, timeout = 8000) {
  const end = Date.now() + timeout;
  for (;;) {
    try {
      return await check();
    } catch (error) {
      if (Date.now() > end) throw new Error(`${what}: ${error.message}`);
      await new Promise((r) => setTimeout(r, 100));
    }
  }
}

export async function createProject(directory) {
  for (const [name, content] of Object.entries(FILES)) {
    await mkdir(dirname(join(directory, name)), { recursive: true });
    await writeFile(join(directory, name), content);
  }
  const git = (...args) =>
    execFileSync('git', ['-C', directory, ...args], {
      stdio: 'pipe',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Demo',
        GIT_AUTHOR_EMAIL: 'demo@example.invalid',
        GIT_COMMITTER_NAME: 'Demo',
        GIT_COMMITTER_EMAIL: 'demo@example.invalid',
      },
    });
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Demo');
  git('config', 'user.email', 'demo@example.invalid');
  // The tests compare file contents, which Git for Windows would change.
  git('config', 'core.autocrlf', 'false');
  git('add', '-A');
  git('commit', '-qm', 'Initial commit');
}

/**
 * `folders` are opened beside the demo project, as further workspace roots. `settings` are in
 * place before the application starts.
 */
export async function launch({ port = 4444, folders = [], settings } = {}) {
  const work = await mkdtemp(join(tmpdir(), 'kittycode-e2e-'));
  const project = join(work, 'demo');
  const home = join(work, 'home');
  await createProject(project);
  // A test run must not show up on the profile of whoever has Discord open.
  await mkdir(join(home, 'config'), { recursive: true });
  await writeFile(
    join(home, 'config/settings.json'),
    JSON.stringify({
      'privacy.discordApplicationId': '',
      // Nor may it fetch and offer a newer release in the middle of a test.
      'privacy.checkForUpdates': false,
      ...settings,
    }),
  );
  for (const [name, files] of folders)
    for (const [file, content] of Object.entries(files)) {
      await mkdir(dirname(join(work, name, file)), { recursive: true });
      await writeFile(join(work, name, file), content);
    }
  await mkdir(output, { recursive: true });

  // Its own process group, so that the driver, the web driver and the app can all be stopped.
  // Windows needs Microsoft's driver for its web view, which is not always on the PATH.
  const native = process.env.KITTYCODE_NATIVE_DRIVER;
  // On Windows the application's processes would keep an inherited pipe open, and the test
  // runner would wait for them. A file does no harm.
  const log = windows ? openSync(join(output, 'driver.log'), 'a') : null;
  const server = spawn(
    'tauri-driver',
    [
      ...['--port', String(port), '--native-port', String(port + 1)],
      ...(native ? ['--native-driver', native] : []),
    ],
    {
      env: { ...process.env, KITTYCODE_HOME: home },
      stdio: ['ignore', log ?? 'inherit', log ?? 'inherit'],
      detached: !windows,
    },
  );
  if (log !== null) closeSync(log);
  const stopServer = () => {
    try {
      if (windows) execFileSync('taskkill', ['/T', '/F', '/PID', String(server.pid)]);
      else process.kill(-server.pid, 'SIGKILL');
    } catch {
      // Already gone.
    }
  };
  // An interrupted run must not leave the driver behind: it would block the next one.
  process.once('exit', stopServer);
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => {
      stopServer();
      process.exit(1);
    });
  const driver = new Driver(`http://127.0.0.1:${port}`);
  const end = Date.now() + 15000;
  for (;;) {
    try {
      await driver.request('GET', '/status');
      break;
    } catch (error) {
      if (Date.now() > end) throw error;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  await driver.start(binary, [project, ...folders.map(([name]) => join(work, name))]);
  return {
    driver,
    project,
    home,
    async close() {
      // A window that asks about unsaved files must not keep the test run alive.
      const patience = new Promise((resolve) => setTimeout(resolve, 5000).unref());
      await Promise.race([driver.stop().catch(() => {}), patience]);
      stopServer();
      await rm(work, { recursive: true, force: true });
    },
  };
}

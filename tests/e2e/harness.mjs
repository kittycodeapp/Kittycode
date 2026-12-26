/** Starts the application under WebDriver, with an isolated profile and a fresh demo project. */
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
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

/** Picks an entry of one of the application's drop-downs, once the list holds it. */
export const choose = (driver, selector, label, options = {}) =>
  driver.waitFor(
    `const button = document.querySelector(arguments[0]);
     if (!button || button.disabled) return false;
     if (button.getAttribute('aria-expanded') !== 'true') { button.click(); return false; }
     const entry = [...document.querySelectorAll('.context-menu button')]
       .find((item) => item.querySelector('.menu-label')?.textContent === arguments[1]);
     // The list is as it was when it opened: close it and look again.
     if (!entry) { button.click(); return false; }
     entry.click();
     return true;`,
    { args: [selector, label], what: `${label} in ${selector}`, ...options },
  );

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

/** How to stop what is still running. */
const running = new Set();
const stopAll = () => running.forEach((stop) => stop());
// An interrupted run must not leave anything behind: it would block the next one.
process.once('exit', stopAll);
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    stopAll();
    process.exit(1);
  });

/** Starts a program and returns how to stop it, together with everything it started. */
function start(program, args, env, log) {
  // On Windows the application's processes would keep an inherited pipe open, and the test
  // runner would wait for them. A file does no harm.
  const file = windows ? openSync(join(output, log), 'a') : null;
  const child = spawn(program, args, {
    env,
    stdio: ['ignore', file ?? 'inherit', file ?? 'inherit'],
    // A process group of its own, which can be stopped as a whole.
    detached: !windows,
  });
  if (file !== null) closeSync(file);
  const stop = () => {
    if (!running.delete(stop)) return;
    try {
      if (windows)
        execFileSync('taskkill', ['/T', '/F', '/PID', `${child.pid}`], { stdio: 'ignore' });
      else process.kill(-child.pid, 'SIGKILL');
    } catch {
      // Already gone.
    }
  };
  running.add(stop);
  return stop;
}

/** Ends the session. A window that asks about unsaved files must not keep the run alive. */
const endSession = (driver) =>
  Promise.race([
    driver.stop().catch(() => {}),
    new Promise((done) => setTimeout(done, 5000).unref()),
  ]);

/** Linux: tauri-driver starts the application and passes on to WebKitWebDriver. */
async function underTauriDriver({ port, env }) {
  const native = process.env.KITTYCODE_NATIVE_DRIVER;
  const stop = start(
    'tauri-driver',
    [
      ...['--port', `${port}`, '--native-port', `${port + 1}`],
      ...(native ? ['--native-driver', native] : []),
    ],
    env,
    'driver.log',
  );
  const driver = new Driver(`http://127.0.0.1:${port}`);
  await eventually(() => driver.request('GET', '/status'), 'tauri-driver', 15000);
  return {
    driver,
    open: (args) => driver.start({ 'tauri:options': { application: binary, args } }),
    quit: () => endSession(driver),
    stop,
  };
}

/**
 * What the web view on Windows is started with for the tests: the port the driver attaches to,
 * and no slowing down of a window behind another one.
 */
export const browserArguments = (port = 4444) =>
  [
    `--remote-debugging-port=${port + 1}`,
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
  ].join(' ');

/** The command line of the running web view, to see which arguments it took. */
const webViewCommandLine = () =>
  execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `(Get-CimInstance Win32_Process -Filter "name='msedgewebview2.exe'").CommandLine |
         Where-Object { $_ -notmatch '--type=' }`,
    ],
    { encoding: 'utf8' },
  ).trim();

/**
 * Windows: Microsoft's driver cannot start this application itself. It turns every argument into
 * a switch, and it waits for the web view's debugging port in a profile of its own choosing,
 * while the application names one. So the application is started here, as a user would start it,
 * and the driver attaches to its web view.
 *
 * The web view gets the port through its environment. It ignores that in a program which runs as
 * administrator, as every program does on GitHub's machines: there the same arguments have to be
 * in the machine's policy for WebView2, as `.github/workflows/package.yml` sets it.
 */
async function underEdgeDriver({ port, env, work }) {
  const stopDriver = start(
    // Its version has to be the web view's.
    process.env.KITTYCODE_NATIVE_DRIVER ?? 'msedgedriver',
    [
      `--port=${port}`,
      '--verbose',
      '--append-log',
      `--log-path=${join(output, 'msedgedriver.log')}`,
    ],
    process.env,
    'driver.log',
  );
  const driver = new Driver(`http://127.0.0.1:${port}`);
  await eventually(() => driver.request('GET', '/status'), 'msedgedriver', 15000);
  const address = `127.0.0.1:${port + 1}`;
  let stopApplication = () => {};
  return {
    driver,
    async open(args) {
      stopApplication = start(
        binary,
        args,
        {
          ...env,
          // A profile for this run alone, so that nothing is left over from the last one.
          WEBVIEW2_USER_DATA_FOLDER: join(work, 'webview'),
          WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: browserArguments(port),
        },
        'app.log',
      );
      await eventually(
        async () => {
          const targets = await (await fetch(`http://${address}/json/list`)).json();
          if (!targets.some((t) => t.type === 'page' && !t.url.startsWith('about:')))
            throw new Error(`it has ${JSON.stringify(targets.map((t) => [t.type, t.url]))}`);
        },
        'the window of the application',
        60000,
      ).catch((error) => {
        throw new Error(`${error.message}; the web view runs as: ${webViewCommandLine() || '-'}`);
      });
      await driver.start({
        browserName: 'webview2',
        'ms:edgeOptions': { debuggerAddress: address },
      });
    },
    async quit() {
      await endSession(driver);
      // The driver only lets go of an application it did not start.
      stopApplication();
      // The next start must not meet the web view of this one: it would take the new
      // application in, without its arguments.
      await eventually(
        async () => {
          const answer = await fetch(`http://${address}/json/version`).catch(() => null);
          if (answer) throw new Error('it still answers');
        },
        'the end of the web view',
        15000,
      );
    },
    stop() {
      stopApplication();
      stopDriver();
    },
  };
}

/**
 * `folders` are opened beside the demo project, as further workspace roots. `settings` are in
 * place before the application starts. `args` replaces the command line, which otherwise names
 * the folders; `env` is added to the environment.
 */
export async function launch({ port = 4444, folders = [], settings, args, env = {} } = {}) {
  // The long form: Windows hands out a shortened one, which the application would not report.
  const work = await realpath(await mkdtemp(join(tmpdir(), 'kittycode-e2e-')));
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

  const under = windows ? underEdgeDriver : underTauriDriver;
  const environment = {
    ...process.env,
    KITTYCODE_HOME: home,
    // No test asks the real marketplace; nothing listens on this port. A debug build only.
    KITTYCODE_MARKET_URL: 'http://127.0.0.1:9/',
    ...env,
  };
  const session = await under({ port, work, env: environment });
  try {
    await session.open(args ?? [project, ...folders.map(([name]) => join(work, name))]);
  } catch (error) {
    session.stop();
    throw error;
  }
  return {
    driver: session.driver,
    project,
    home,
    env: environment,
    /** Ends the application and starts it again, without naming a folder. */
    async restart() {
      await session.quit();
      await session.open([]);
    },
    async close() {
      await session.quit().catch((error) => console.warn(error.message));
      session.stop();
      // Windows releases the files of a program a moment after it has ended.
      await rm(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }).catch(
        (error) => console.warn(`left behind: ${error.message}`),
      );
    },
  };
}

/** Opens one of the menus: the button shows their names. */
export async function openMenu(driver, name) {
  await driver.click('.menu-button button');
  await driver.click('.menu-title', name);
}

/** What the real application tells Discord, heard by a stand-in for the Discord app. */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { eventually, launch } from './harness.mjs';
import { Key } from './webdriver.mjs';

const APPLICATION = '123456789012345678';

let app;
let driver;
let runtime;
let discord;
let applicationId;
/** Every activity the application has set, the newest last. */
const activities = [];

function frame(opcode, data) {
  const body = Buffer.from(JSON.stringify(data));
  const header = Buffer.alloc(8);
  header.writeUInt32LE(opcode, 0);
  header.writeUInt32LE(body.length, 4);
  return Buffer.concat([header, body]);
}

function serve(socket) {
  let received = Buffer.alloc(0);
  socket.on('error', () => {});
  socket.on('data', (chunk) => {
    received = Buffer.concat([received, chunk]);
    while (received.length >= 8 && received.length >= 8 + received.readUInt32LE(4)) {
      const opcode = received.readUInt32LE(0);
      const end = 8 + received.readUInt32LE(4);
      const data = JSON.parse(received.subarray(8, end).toString());
      received = received.subarray(end);
      if (opcode === 0) {
        applicationId = data.client_id;
        socket.write(frame(1, { cmd: 'DISPATCH', evt: 'READY' }));
      } else if (data.cmd === 'SET_ACTIVITY') activities.push(data.args.activity);
    }
  });
}

const shows = (what, check) =>
  eventually(async () => check(activities.at(-1)), what, 15_000).catch((error) => {
    throw new Error(`${error.message}; last: ${JSON.stringify(activities.at(-1))}`);
  });

describe('Discord presence', { concurrency: false }, () => {
  before(async () => {
    runtime = await mkdtemp(join(tmpdir(), 'kittycode-discord-'));
    discord = createServer(serve);
    // The first place the application looks, so a real Discord is never touched. Windows has
    // one name for it, which a running Discord holds: the tests then fail here.
    const address =
      process.platform === 'win32'
        ? String.raw`\\?\pipe\discord-ipc-0`
        : join(runtime, 'discord-ipc-0');
    await new Promise((done, fail) => discord.once('error', fail).listen(address, done));
    process.env.XDG_RUNTIME_DIR = runtime;
    app = await launch({ settings: { 'privacy.discordApplicationId': APPLICATION } });
    driver = app.driver;
    await driver.waitForSelector('.dialog');
    await driver.click('.dialog button', 'Trust folder');
  });
  after(async () => {
    await app?.close();
    discord?.close();
    await rm(runtime, { recursive: true, force: true });
  });

  const openSettings = async (category) => {
    await driver.press(Key.Control, ',');
    await driver.waitForSelector('.settings-page');
    await driver.click('.settings-page nav button', category);
  };
  /** Switches a setting, then goes back to the file, whose report must show the change. */
  const toggle = async (key) => {
    await openSettings('Privacy');
    await driver.click(`[id="setting-${key}"]`);
  };
  const backToFile = () => driver.click('.tab-title', 'main.rs');

  it('announces the folder before a file is open', async () => {
    await shows('the folder', (activity) => {
      assert.equal(activity.details, 'No file open');
      assert.equal(activity.state, 'In demo');
    });
    assert.equal(applicationId, APPLICATION);
  });

  it('follows the file and the line, with the logo and the download button', async () => {
    await driver.click('.tree-row', 'src');
    await driver.click('.tree-row', 'main.rs');
    await shows('the file', (activity) =>
      assert.match(activity.details, /^main\.rs, line 1 of \d+$/),
    );
    await driver.click('.view-line', 'fn main');
    await shows('the line', (activity) =>
      assert.match(activity.details, /^main\.rs, line 17 of \d+$/),
    );
    const activity = activities.at(-1);
    // The number depends on how far the language server is.
    assert.match(activity.state, /^In demo, \d+ errors?$/);
    assert.equal(activity.assets.large_text, 'Rust');
    assert.equal(activity.assets.large_image, 'https://kittycode.dev/discord/glass-pink/rust.png');
    assert.deepEqual(activity.buttons, [{ label: 'Download now', url: 'https://kittycode.dev' }]);
    // The file's name is shown; no path leaves the application.
    assert.doesNotMatch(JSON.stringify(activity), /src[\\/]|kittycode-e2e/);
  });

  it('uses the logos of the chosen theme', async () => {
    await openSettings('Themes');
    await driver.click('.theme-card[data-theme-id="midnight"]');
    await backToFile();
    await shows('the theme', (activity) =>
      assert.equal(activity.assets.large_image, 'https://kittycode.dev/discord/midnight/rust.png'),
    );
  });

  it('can leave each part out, and be switched off', async () => {
    await toggle('privacy.discordFolderName');
    await backToFile();
    await shows('no folder', (activity) => assert.match(activity.state, /^\d+ errors?$/));
    await toggle('privacy.discordErrorCount');
    await backToFile();
    await shows('no number', (activity) => assert.equal(activity.state, undefined));
    await toggle('privacy.discordFileName');
    await backToFile();
    await shows('no name', (activity) => assert.match(activity.details, /^Line \d+ of \d+$/));
    await toggle('privacy.discordPresence');
    await shows('nothing', (activity) => assert.equal(activity, null));
  });
});

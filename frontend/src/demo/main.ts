/** The web demo: the real interface, with its backend played by `backend.ts`. */
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { version } from '../../../apps/desktop/src-tauri/tauri.conf.json';
import './demo.css';
import { createBackend } from './backend';
import { fromAddress, themeSettings, type FromPage } from './page';
import { ROOT } from './project';
import { runScript } from './run';

// Keybindings differ on a Mac; Windows visitors get the same ones as Linux.
const platform = /Mac|iPhone|iPad/.test(navigator.userAgent) ? 'macos' : 'linux';

const address = fromAddress(location.search);
// While the website is still asking for a theme, the demo must not take the keyboard. It would
// by itself, and an `inert` frame does not stop it; its own document has to be inert.
document.body.inert = address.asking === true;

mockWindows('main');
mockIPC(
  createBackend({
    platform,
    version,
    settings: themeSettings(address),
    run: runScript,
    notice: (text) => void import('../state/ui').then(({ notify }) => notify(text, 'info')),
  }),
  { shouldMockEvents: true },
);

/** The website around the demo chooses its theme and hands over the keyboard. */
async function connectPage() {
  if (parent === window) return;
  const { updateSettings } = await import('../settings/store');
  const { activeEditor } = await import('../editor/instances');
  addEventListener('message', (event: MessageEvent<FromPage | null>) => {
    if (event.source !== parent || event.origin !== location.origin || !event.data) return;
    const settings = themeSettings(event.data);
    if (Object.keys(settings).length > 0) void updateSettings(settings);
    if (typeof event.data.asking === 'boolean') document.body.inert = event.data.asking;
    if (event.data.focus === true) activeEditor()?.focus();
  });
  // Only now can the demo listen; a visitor may have chosen long before.
  parent.postMessage({ demo: 'ready' }, location.origin);
}

async function start() {
  const { workspaceOpened } = await import('../state/workspace');
  const { openFile } = await import('../editor/actions');
  const { newTerminal } = await import('../terminal/store');
  let first = true;
  workspaceOpened.on(() => {
    if (!first) return;
    first = false;
    // The shell first, so that the file ends up with the keyboard.
    void newTerminal()
      .then(() => openFile(`${ROOT}/src/main.rs`))
      .then(connectPage);
  });
  await import('../main');
}

void start();

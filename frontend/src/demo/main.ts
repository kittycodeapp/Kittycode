/** The web demo: the real interface, with its backend played by `backend.ts`. */
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { version } from '../../../apps/desktop/src-tauri/tauri.conf.json';
import './demo.css';
import { createBackend } from './backend';
import { ROOT } from './project';
import { runScript } from './run';

const asked = new URLSearchParams(location.search).get('theme');
// Keybindings differ on a Mac; Windows visitors get the same ones as Linux.
const platform = /Mac|iPhone|iPad/.test(navigator.userAgent) ? 'macos' : 'linux';

mockWindows('main');
mockIPC(
  createBackend({
    platform,
    version,
    settings: asked ? { 'workbench.colorTheme': asked } : {},
    run: runScript,
    notice: (text) => void import('../state/ui').then(({ notify }) => notify(text, 'info')),
  }),
  { shouldMockEvents: true },
);

async function start() {
  const { workspaceOpened } = await import('../state/workspace');
  const { openFile } = await import('../editor/actions');
  const { newTerminal } = await import('../terminal/store');
  let first = true;
  workspaceOpened.on(() => {
    if (!first) return;
    first = false;
    // The shell first, so that the file ends up with the keyboard.
    void newTerminal().then(() => openFile(`${ROOT}/src/main.rs`));
  });
  await import('../main');

  // The page around the demo can change its theme.
  const { updateSetting } = await import('../settings/store');
  addEventListener('message', (event: MessageEvent<{ theme?: unknown }>) => {
    if (event.origin === location.origin && typeof event.data?.theme === 'string')
      void updateSetting('workbench.colorTheme', event.data.theme);
  });
}

void start();

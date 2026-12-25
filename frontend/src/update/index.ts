/**
 * Asks update.kittycode.dev for a newer version, downloads it and offers to restart into it.
 * The download is only installed if its signature fits the key built into the application.
 */
import { getAllWindows, getCurrentWindow } from '@tauri-apps/api/window';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { confirmClose } from '../editor/actions';
import { api } from '../ipc';
import { setting } from '../settings/store';
import { notify, reportError } from '../state/ui';

const FIRST_LOOK = 5_000;
const EVERY = 4 * 60 * 60 * 1000;

let looking = false;
let ready: Update | null = null;

/** `asked` is true when a person wants to know, so that "no" and failures are said too. */
export async function checkForUpdates(asked: boolean): Promise<void> {
  if (ready) {
    if (asked) offer(ready);
    return;
  }
  if (looking) return;
  looking = true;
  try {
    const update = await check({ timeout: 30_000 });
    if (!update) {
      if (asked) notify('KittyCode is up to date.', 'success');
      return;
    }
    if (asked) notify(`Downloading KittyCode ${update.version}…`);
    await update.download();
    ready = update;
    offer(update);
  } catch (error) {
    // Being offline is not worth a message to someone who did not ask.
    if (asked) reportError(error, 'Update');
    else console.warn('update check', error);
  } finally {
    looking = false;
  }
}

function offer(update: Update): void {
  notify(`KittyCode ${update.version} is ready to install.`, 'info', [
    { label: 'Restart now', run: () => void install(update) },
  ]);
}

async function install(update: Update): Promise<void> {
  try {
    // Installing ends the program, and each window can only ask about its own files.
    const own = getCurrentWindow().label;
    if ((await getAllWindows()).some((window) => window.label !== own)) {
      notify('Close the other windows first, then restart.', 'warning');
      return offer(update);
    }
    if (!(await confirmClose())) return offer(update);
    // On Windows the installer takes over here and starts KittyCode again itself.
    await update.install();
    await api.appRestart();
  } catch (error) {
    reportError(error, 'Update');
    offer(update);
  }
}

/** Only the first window looks by itself, so that a new version is announced once. */
export function initUpdates(primary: boolean): void {
  if (!primary) return;
  const look = () => {
    if (setting.boolean('privacy.checkForUpdates')) void checkForUpdates(false);
  };
  setTimeout(look, FIRST_LOOK);
  setInterval(look, EVERY);
}

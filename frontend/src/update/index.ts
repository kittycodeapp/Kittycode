/**
 * Asks update.kittycode.dev for a newer version, shows what it brings and installs it on request.
 * The download is only installed if its signature fits the key built into the application.
 */
import { getVersion } from '@tauri-apps/api/app';
import { getAllWindows, getCurrentWindow } from '@tauri-apps/api/window';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { create } from 'zustand';
import { confirmClose } from '../editor/actions';
import { api } from '../ipc';
import { errorMessage } from '../lib/errors';
import { setting } from '../settings/store';
import { notify } from '../state/ui';
import { builtInHighlights, highlights } from './notes';

const FIRST_LOOK = 800;
const EVERY = 4 * 60 * 60 * 1000;

/** What the update window is about. `installed` is the first start after an update. */
export type Phase =
  'checking' | 'current' | 'downloading' | 'ready' | 'installing' | 'failed' | 'installed';

export interface UpdateState {
  open: boolean;
  phase: Phase;
  /** The version the window speaks of, and the one it replaces. */
  version: string;
  from: string | null;
  notes: string[];
  /** Downloaded share in percent, or null while the size is unknown. */
  progress: number | null;
  error: string | null;
}

export const useUpdate = create<UpdateState>(() => ({
  open: false,
  phase: 'checking',
  version: '',
  from: null,
  notes: [],
  progress: null,
  error: null,
}));

const set = useUpdate.setState;
let looking = false;
let found: Update | null = null;
let downloaded = false;

export function closeUpdateWindow(): void {
  // While installing it stays: what is typed behind it would no longer be asked about.
  if (useUpdate.getState().phase !== 'installing') set({ open: false });
}

/**
 * `asked` is a person who wants to know, so that "no" and failures are said too. At `start` a new
 * version opens the window by itself; `later` on it only leaves a note, to interrupt nobody.
 */
export async function checkForUpdates(when: 'asked' | 'start' | 'later'): Promise<void> {
  if (found) {
    if (when === 'asked') set({ open: true });
    return;
  }
  if (looking) {
    // The look under way answers this one too.
    if (when === 'asked') set({ open: true, phase: 'checking', error: null });
    return;
  }
  looking = true;
  if (when === 'asked') set({ open: true, phase: 'checking', error: null });
  try {
    const update = await check({ timeout: 30_000 });
    if (!update) {
      // A window opened by hand meanwhile waits for this answer, whoever asked first.
      if (useUpdate.getState().phase === 'checking')
        set({
          phase: 'current',
          version: await getVersion(),
          from: null,
          notes: builtInHighlights(await getVersion()),
        });
      return;
    }
    found = update;
    set({
      phase: 'downloading',
      version: update.version,
      from: update.currentVersion,
      notes: highlights(update.body ?? ''),
      progress: null,
      error: null,
      ...(when === 'later' ? {} : { open: true }),
    });
    await download(update);
    // Nobody saw it fail: the next look starts over.
    if (!downloaded && !useUpdate.getState().open) found = null;
    if (when === 'later' && downloaded && !useUpdate.getState().open)
      notify(`KittyCode ${update.version} is ready to install.`, 'info', [
        { label: 'Show', run: () => set({ open: true }) },
      ]);
  } catch (error) {
    // Being offline is not worth a message to someone who did not ask.
    const { open, phase } = useUpdate.getState();
    if (open && phase === 'checking') set({ phase: 'failed', error: errorMessage(error) });
    else console.warn('update check', error);
  } finally {
    looking = false;
  }
}

async function download(update: Update): Promise<void> {
  set({ phase: 'downloading', progress: null, error: null });
  let size = 0;
  let got = 0;
  try {
    await update.download((event) => {
      if (event.event === 'Started') size = event.data.contentLength ?? 0;
      if (event.event !== 'Progress') return;
      got += event.data.chunkLength;
      const progress = size ? Math.min(100, Math.floor((got / size) * 100)) : null;
      if (progress !== useUpdate.getState().progress) set({ progress });
    });
    downloaded = true;
    set({ phase: 'ready', progress: 100 });
  } catch (error) {
    console.warn('update download', error);
    set({ phase: 'failed', error: errorMessage(error) });
  }
}

/** Whatever failed, once more. */
export async function retryUpdate(): Promise<void> {
  if (!found) return checkForUpdates('asked');
  if (!downloaded) return download(found);
  return installUpdate();
}

export async function installUpdate(): Promise<void> {
  if (!found || !downloaded || useUpdate.getState().phase === 'installing') return;
  // Out of the way of the questions about unsaved files.
  set({ open: false, phase: 'ready', error: null });
  try {
    // Installing ends the program, and each window can only ask about its own files.
    const own = getCurrentWindow().label;
    if ((await getAllWindows()).some((window) => window.label !== own)) {
      notify('Close the other windows first, then restart.', 'warning');
      return set({ open: true });
    }
    if (!(await confirmClose())) return set({ open: true });
    set({ open: true, phase: 'installing' });
    // On Windows the installer takes over here and starts KittyCode again itself.
    await found.install();
    await api.appRestart();
  } catch (error) {
    console.warn('update install', error);
    set({ open: true, phase: 'failed', error: errorMessage(error) });
  }
}

/** Says what is new on the first start after an update, and remembers which version ran. */
export async function welcomeUpdate(current: string): Promise<void> {
  // All read at once, before the start of the application writes any of them.
  const [last, layout, workspace] = await Promise.all([
    api.kvGet('lastVersion'),
    api.kvGet('layout'),
    api.kvGet('lastWorkspace'),
  ]);
  if (last === current) return;
  await api.kvSet('lastVersion', current);
  // Up to 0.3.0 no version was written down. What was left behind tells an update from a first start.
  const used = last !== null || layout !== null || workspace !== null;
  // Going back to an older version is no news.
  if (!used || (last !== null && current.localeCompare(last, 'en', { numeric: true }) < 0)) return;
  set({
    open: true,
    phase: 'installed',
    version: current,
    from: last,
    notes: builtInHighlights(current),
    error: null,
  });
}

/** Only the first window looks by itself, so that a new version is announced once. */
export function initUpdates(primary: boolean, version: string): void {
  if (!primary) return;
  void welcomeUpdate(version).catch((error: unknown) => console.warn('what is new', error));
  const look = (when: 'start' | 'later') => {
    if (setting.boolean('privacy.checkForUpdates')) void checkForUpdates(when);
  };
  setTimeout(() => look('start'), FIRST_LOOK);
  setInterval(() => look('later'), EVERY);
}

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { version as current } from '../../apps/desktop/src-tauri/tauri.conf.json';
import { builtInHighlights, highlights } from '../src/update/notes';

const world = vi.hoisted(() => ({
  kv: new Map<string, string>(),
  update: null as unknown,
  toasts: [] as { message: string; actions?: { run: () => void }[] }[],
  restarted: 0,
}));
vi.mock('@tauri-apps/api/app', () => ({ getVersion: async () => '0.3.0' }));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ label: 'main' }),
  getAllWindows: async () => [{ label: 'main' }],
}));
vi.mock('@tauri-apps/plugin-updater', () => ({ check: async () => world.update }));
vi.mock('../src/editor/actions', () => ({ confirmClose: async () => true }));
vi.mock('../src/ipc', () => ({
  api: {
    kvGet: async (key: string) => world.kv.get(key) ?? null,
    kvSet: async (key: string, value: string) => void world.kv.set(key, value),
    appRestart: async () => void world.restarted++,
  },
}));
vi.mock('../src/settings/store', () => ({ setting: { boolean: () => true } }));
vi.mock('../src/state/ui', () => ({
  notify: (message: string, _kind: string, actions?: { run: () => void }[]) =>
    world.toasts.push({ message, actions }),
}));

/** A fresh copy of the module, as after a start of the application. */
async function start() {
  vi.resetModules();
  return import('../src/update');
}

function release(fail = 0) {
  const install = vi.fn(async () => {});
  return {
    version: '0.4.0',
    currentVersion: '0.3.0',
    body: '- **One** thing,\n  on two lines.\n- Another.',
    install,
    download: vi.fn(async (progress: (event: unknown) => void) => {
      if (fail-- > 0) throw new Error('connection lost');
      progress({ event: 'Started', data: { contentLength: 200 } });
      progress({ event: 'Progress', data: { chunkLength: 50 } });
    }),
  };
}

beforeEach(() => {
  world.kv.clear();
  world.update = null;
  world.toasts = [];
  world.restarted = 0;
});

describe('release notes', () => {
  it('reads the points of a list without markup', () => {
    expect(highlights('Text\n\n- **A** `b` [c](d),\n  and e.\n- f\n\nNot - this.')).toEqual([
      'A b c, and e.',
      'f',
    ]);
  });
  it('has something to say about the version being built', () => {
    expect(builtInHighlights(current).length).toBeGreaterThan(0);
    expect(builtInHighlights('0.0.1')).toEqual([]);
  });
});

describe('updates', () => {
  it('opens at start with what is new, and installs only on request', async () => {
    const update = release();
    world.update = update;
    const { checkForUpdates, installUpdate, useUpdate } = await start();
    await checkForUpdates('start');
    expect(useUpdate.getState()).toMatchObject({
      open: true,
      phase: 'ready',
      version: '0.4.0',
      from: '0.3.0',
      notes: ['One thing, on two lines.', 'Another.'],
    });
    expect(update.install).not.toHaveBeenCalled();
    await installUpdate();
    expect(update.install).toHaveBeenCalledOnce();
    expect(world.restarted).toBe(1);
  });

  it('stays in the way while installing, and says when that fails', async () => {
    const update = release();
    let fail = (_: Error) => {};
    update.install.mockImplementation(
      () => new Promise<void>((_resolve, reject) => (fail = reject)),
    );
    world.update = update;
    const { checkForUpdates, closeUpdateWindow, installUpdate, useUpdate } = await start();
    await checkForUpdates('start');
    const installing = installUpdate();
    await vi.waitFor(() => expect(update.install).toHaveBeenCalled());
    closeUpdateWindow();
    await installUpdate();
    expect(useUpdate.getState()).toMatchObject({ open: true, phase: 'installing' });
    expect(update.install).toHaveBeenCalledOnce();
    fail(new Error('no room'));
    await installing;
    expect(useUpdate.getState()).toMatchObject({ open: true, phase: 'failed', error: 'no room' });
    expect(world.restarted).toBe(0);
  });

  it('stays closed after "Later" until asked, and comes back at the next start', async () => {
    world.update = release();
    const first = await start();
    await first.checkForUpdates('start');
    first.closeUpdateWindow();
    await first.checkForUpdates('later');
    expect(first.useUpdate.getState().open).toBe(false);
    await first.checkForUpdates('asked');
    expect(first.useUpdate.getState().open).toBe(true);
    const next = await start();
    await next.checkForUpdates('start');
    expect(next.useUpdate.getState().open).toBe(true);
  });

  it('only leaves a note for a version found while working', async () => {
    world.update = release();
    const { checkForUpdates, useUpdate } = await start();
    await checkForUpdates('later');
    expect(useUpdate.getState().open).toBe(false);
    expect(world.toasts.map((toast) => toast.message)).toEqual([
      'KittyCode 0.4.0 is ready to install.',
    ]);
    world.toasts[0]!.actions![0]!.run();
    expect(useUpdate.getState().open).toBe(true);
  });

  it('downloads again after a failure', async () => {
    world.update = release(1);
    const { checkForUpdates, retryUpdate, useUpdate } = await start();
    await checkForUpdates('start');
    expect(useUpdate.getState()).toMatchObject({ phase: 'failed', error: 'connection lost' });
    await retryUpdate();
    expect(useUpdate.getState()).toMatchObject({ phase: 'ready', error: null });
  });

  it('tries again by itself when nobody saw a download fail', async () => {
    world.update = release(1);
    const { checkForUpdates, useUpdate } = await start();
    await checkForUpdates('later');
    expect(world.toasts).toEqual([]);
    await checkForUpdates('later');
    expect(useUpdate.getState().phase).toBe('ready');
    expect(world.toasts).toHaveLength(1);
  });

  it('says so when there is nothing newer, but only to whoever asks', async () => {
    const { checkForUpdates, useUpdate } = await start();
    await checkForUpdates('start');
    expect(useUpdate.getState().open).toBe(false);
    await checkForUpdates('asked');
    expect(useUpdate.getState()).toMatchObject({ open: true, phase: 'current', version: '0.3.0' });
  });
});

describe('after an update', () => {
  const welcomed = async (version: string) => {
    const { welcomeUpdate, useUpdate } = await start();
    await welcomeUpdate(version);
    return useUpdate.getState();
  };

  it('says nothing on the very first start, nor on the next one', async () => {
    expect((await welcomed(current)).open).toBe(false);
    expect((await welcomed(current)).open).toBe(false);
  });

  it('welcomes a copy that was used before versions were written down', async () => {
    world.kv.set('lastWorkspace', '["/a"]');
    expect(await welcomed(current)).toMatchObject({ open: true, phase: 'installed', from: null });
    expect((await welcomed(current)).open).toBe(false);
  });

  it('names both versions, and is quiet after going back', async () => {
    world.kv.set('lastVersion', '0.3.0');
    expect(await welcomed('0.10.0')).toMatchObject({ open: true, from: '0.3.0' });
    expect((await welcomed('0.9.0')).open).toBe(false);
  });
});

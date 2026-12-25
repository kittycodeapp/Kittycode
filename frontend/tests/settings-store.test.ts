import { describe, expect, it, vi } from 'vitest';
import { reloadSettings, updateSetting, useSettings } from '../src/settings/store';

const file = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock('../src/ipc', () => ({
  api: {
    configLoad: async () => ({ ...file }),
    configUpdate: async (_name: string, key: string, value: unknown) => {
      file[key] = value;
      return { ...file };
    },
  },
}));

describe('settings store', () => {
  it('never brings an older value back while a newer one is being written', async () => {
    const seen: unknown[] = [];
    useSettings.subscribe((state) => seen.push(state.values['editor.tabSize']));
    const first = updateSetting('editor.tabSize', 2);
    // What the backend's report of the first write sets off, before the second is made.
    const reload = reloadSettings();
    const second = updateSetting('editor.tabSize', 8);
    await Promise.all([first, reload, second]);
    expect(seen.slice(seen.indexOf(8))).not.toContain(2);
    expect(useSettings.getState().values['editor.tabSize']).toBe(8);
  });
});

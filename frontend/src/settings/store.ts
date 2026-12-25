/** User settings, persisted to settings.json. Only values that differ from defaults are kept. */
import { create } from 'zustand';
import { api } from '../ipc';
import { reportError } from '../state/ui';
import { DEFINITIONS, sanitize, type SettingValue } from './schema';

interface SettingsState {
  values: Record<string, unknown>;
  /** Set when settings.json could not be read; we then never overwrite it. */
  broken: boolean;
}

export const useSettings = create<SettingsState>(() => ({ values: {}, broken: false }));

export function read(values: Record<string, unknown>, key: string): SettingValue {
  const definition = DEFINITIONS.get(key);
  if (!definition) return (values[key] as SettingValue | undefined) ?? '';
  return key in values ? sanitize(definition, values[key]) : definition.default;
}

export const setting = {
  get: (key: string) => read(useSettings.getState().values, key),
  boolean: (key: string) => setting.get(key) === true,
  number: (key: string) => Number(setting.get(key)),
  string: (key: string) => String(setting.get(key)),
  list: (key: string) => setting.get(key) as string[],
};

export function useSetting<T extends SettingValue = SettingValue>(key: string): T {
  return useSettings((state) => read(state.values, key)) as T;
}

/** `wanted` says, once the file has been read, whether it is still the newest there is. */
export async function loadSettings(wanted = () => true): Promise<void> {
  try {
    const values = await api.configLoad('settings');
    if (wanted()) useSettings.setState({ values, broken: false });
  } catch (error) {
    useSettings.setState({ broken: true });
    reportError(error, 'Settings were not loaded');
  }
}

/** Reads and writes of the file happen one after the other. */
let pending = Promise.resolve();
let revision = 0;

/** Takes over what another window, or an edit of the file, has changed. */
export function reloadSettings(): Promise<void> {
  // A change made here since then is newer than the file, which does not have it yet.
  const seen = revision;
  pending = pending.then(() => loadSettings(() => seen === revision));
  return pending;
}

export function updateSetting(key: string, value: SettingValue | undefined): Promise<void> {
  return updateSettings({ [key]: value });
}

/** Several settings at once, so that nothing reacts to a state in between. */
export function updateSettings(changes: Record<string, SettingValue | undefined>): Promise<void> {
  const { values, broken } = useSettings.getState();
  if (broken) {
    reportError('Fix settings.json before changing settings here.');
    return Promise.resolve();
  }
  const next = { ...values };
  for (const [key, value] of Object.entries(changes)) {
    const definition = DEFINITIONS.get(key);
    if (value === undefined || JSON.stringify(value) === JSON.stringify(definition?.default))
      delete next[key];
    else next[key] = value;
  }
  // Shown at once; the file is then changed by these keys only.
  useSettings.setState({ values: next });
  const own = ++revision;
  pending = pending
    .then(async () => {
      let saved = next;
      for (const key of Object.keys(changes))
        saved = await api.configUpdate('settings', key, next[key]);
      if (own === revision) useSettings.setState({ values: saved });
    })
    .catch((error: unknown) => reportError(error, 'Settings were not saved'));
  return pending;
}

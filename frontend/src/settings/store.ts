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

export async function loadSettings(): Promise<void> {
  try {
    const values = await api.configLoad('settings');
    useSettings.setState({ values, broken: false });
  } catch (error) {
    useSettings.setState({ broken: true });
    reportError(error, 'Settings were not loaded');
  }
}

let pending = Promise.resolve();

export function updateSetting(key: string, value: SettingValue | undefined): Promise<void> {
  const { values, broken } = useSettings.getState();
  if (broken) {
    reportError('Fix settings.json before changing settings here.');
    return Promise.resolve();
  }
  const next = { ...values };
  const definition = DEFINITIONS.get(key);
  if (value === undefined || JSON.stringify(value) === JSON.stringify(definition?.default))
    delete next[key];
  else next[key] = value;
  useSettings.setState({ values: next });
  // Writes are chained so that a fast series of changes cannot be saved out of order.
  pending = pending
    .then(() => api.configSave('settings', next))
    .catch((error: unknown) => reportError(error, 'Settings were not saved'));
  return pending;
}

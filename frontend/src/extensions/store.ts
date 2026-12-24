/** The installed extensions and what the user does with them. */
import { open } from '@tauri-apps/plugin-dialog';
import { create } from 'zustand';
import { getCommand, registerCommands } from '../commands/registry';
import { api, type InstalledExtension } from '../ipc';
import { errorMessage } from '../lib/errors';
import { setExtensionSettings } from '../settings/schema';
import { setting, useSettings } from '../settings/store';
import { confirm, notify, reportError } from '../state/ui';
import { applyTheme } from '../themes/apply';
import { setExtensionThemes } from '../themes/registry';
import {
  executeExtensionCommand,
  initExtensionEvents,
  onExtensionFailure,
  runningIds,
  runningVersion,
  startExtension,
  stopExtension,
} from './host';
import {
  contributedCommands,
  contributedSettings,
  contributedThemes,
  PERMISSIONS,
} from './manifest';

interface ExtensionsState {
  installed: InstalledExtension[];
  /** Folders and contributions that could not be loaded. */
  problems: string[];
  /** Why an enabled extension is not running, by id. */
  failures: Record<string, string>;
}

export const useExtensions = create<ExtensionsState>(() => ({
  installed: [],
  problems: [],
  failures: {},
}));

let removeCommands = () => {};
/** Applications of the extension list are done one after the other. */
let queue = Promise.resolve();

async function apply(): Promise<void> {
  const listing = await api.ext.list();
  const problems = [...listing.problems];
  const loaded = setting.boolean('extensions.enabled')
    ? listing.extensions.filter((extension) => extension.enabled)
    : [];

  for (const id of runningIds()) {
    const wanted = loaded.find((e) => e.id === id);
    if (!wanted || wanted.manifest.version !== runningVersion(id)) stopExtension(id);
  }

  setExtensionSettings(loaded.flatMap(contributedSettings));

  removeCommands();
  removeCommands = registerCommands(
    loaded.flatMap((extension) =>
      contributedCommands(extension)
        // An extension may add commands, never take the place of one that exists.
        .filter(({ command }) => !getCommand(command))
        .map(({ command, title, category }) => ({
          id: command,
          title,
          category: category ?? extension.manifest.displayName,
          run: () => executeExtensionCommand(extension.id, command),
        })),
    ),
  );

  const themes: unknown[] = [];
  for (const extension of loaded)
    for (const path of contributedThemes(extension)) {
      try {
        themes.push(JSON.parse(await api.ext.readAsset(extension.id, path)));
      } catch (error) {
        problems.push(`${extension.id}: ${path}: ${errorMessage(error)}`);
      }
    }
  problems.push(...setExtensionThemes(themes));
  applyTheme(setting.string('workbench.colorTheme'));

  useExtensions.setState({ installed: listing.extensions, problems, failures: {} });
  for (const extension of loaded)
    await startExtension(extension).catch((error: unknown) =>
      useExtensions.setState((s) => ({
        failures: { ...s.failures, [extension.id]: errorMessage(error) },
      })),
    );
}

export function refreshExtensions(): Promise<void> {
  queue = queue.then(apply).catch((error: unknown) => reportError(error, 'Extensions'));
  return queue;
}

export async function installFromFolder(source?: string): Promise<void> {
  const folder =
    source ?? (await open({ directory: true, title: 'Install Extension from Folder' }));
  if (!folder) return;
  const installed = await api.ext.install(folder);
  await refreshExtensions();
  const { displayName, version } = installed.manifest;
  notify(
    installed.enabled
      ? `${displayName} was updated to ${version}.`
      : `${displayName} ${version} is installed. Enable it in the Extensions view.`,
    'success',
  );
}

/** Enabling is where the user approves what the extension may do. */
export async function enableExtension(extension: InstalledExtension): Promise<void> {
  const { displayName, publisher, permissions } = extension.manifest;
  const asks = permissions.length
    ? `It will be able to:\n${permissions.map((p) => `• ${PERMISSIONS[p]}`).join('\n')}`
    : 'It asks for no permissions.';
  if (!(await confirm(`Enable ${displayName}?`, `Published by ${publisher}.\n\n${asks}`, 'Enable')))
    return;
  await api.ext.setEnabled(extension.id, true);
  await refreshExtensions();
}

export async function disableExtension(extension: InstalledExtension): Promise<void> {
  await api.ext.setEnabled(extension.id, false);
  await refreshExtensions();
}

export async function uninstallExtension(extension: InstalledExtension): Promise<void> {
  const name = extension.manifest.displayName;
  if (!(await confirm(`Uninstall ${name}?`, 'Its folder is removed.', 'Uninstall', true))) return;
  stopExtension(extension.id);
  await api.ext.uninstall(extension.id);
  await refreshExtensions();
}

export async function initExtensions(): Promise<void> {
  initExtensionEvents();
  onExtensionFailure((id, reason) =>
    useExtensions.setState((s) => ({ failures: { ...s.failures, [id]: reason } })),
  );
  useSettings.subscribe((state, previous) => {
    if (state.values['extensions.enabled'] !== previous.values['extensions.enabled'])
      void refreshExtensions();
  });
  await refreshExtensions();
}

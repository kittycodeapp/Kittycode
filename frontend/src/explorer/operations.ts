/** File operations offered by the explorer. */
import { api } from '../ipc';
import { basename, dirname, isInside, join } from '../lib/paths';
import { followRename, openFile } from '../editor/actions';
import { setting } from '../settings/store';
import { confirm, notify, reportError } from '../state/ui';
import { loadFolder, setExpanded, useExplorer } from './store';

async function reload(...folders: string[]) {
  for (const folder of new Set(folders)) await loadFolder(folder);
}

export async function createEntry(parent: string, name: string, dir: boolean): Promise<void> {
  const path = join(parent, name);
  try {
    if (dir) await api.createDir(path);
    else await api.createFile(path);
    await reload(parent);
    useExplorer.setState({ selected: path });
    if (dir) await setExpanded(path, true);
    else await openFile(path);
  } catch (error) {
    reportError(error, `Could not create ${name}`);
  }
}

export async function renameEntry(from: string, to: string): Promise<void> {
  if (from === to) return;
  try {
    await api.rename(from, to);
    await followRename(from, to);
    await reload(dirname(from), dirname(to));
    useExplorer.setState({ selected: to });
  } catch (error) {
    reportError(error, `Could not move ${basename(from)}`);
  }
}

/** Moves or copies `path` into `folder`. */
export async function transfer(path: string, folder: string, copy: boolean): Promise<void> {
  if (isInside(folder, path)) {
    notify('A folder cannot be moved or copied into itself.', 'warning');
    return;
  }
  try {
    if (copy) {
      const target = await api.copy(path, folder);
      await reload(folder);
      useExplorer.setState({ selected: target });
    } else if (dirname(path) !== folder) {
      await renameEntry(path, join(folder, basename(path)));
    }
    await setExpanded(folder, true);
  } catch (error) {
    reportError(error, `Could not ${copy ? 'copy' : 'move'} ${basename(path)}`);
  }
}

export async function trashEntry(path: string): Promise<void> {
  const name = basename(path);
  if (
    setting.boolean('files.confirmDelete') &&
    !(await confirm(
      `Move “${name}” to the trash?`,
      'You can restore it from the trash.',
      'Move to Trash',
      true,
    ))
  )
    return;
  try {
    await api.trash(path);
    await reload(dirname(path));
  } catch (error) {
    reportError(error, `Could not delete ${name}`);
  }
}

export async function paste(folder: string): Promise<void> {
  const { clipboard } = useExplorer.getState();
  if (!clipboard) return;
  await transfer(clipboard.path, folder, !clipboard.cut);
  if (clipboard.cut) useExplorer.setState({ clipboard: null });
}

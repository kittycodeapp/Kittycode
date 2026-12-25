/** The folders that are open, whether they are trusted, and file system changes. */
import { open } from '@tauri-apps/plugin-dialog';
import { create } from 'zustand';
import { handleDiskChanges } from '../editor/documents';
import { api } from '../ipc';
import { Emitter } from '../lib/emitter';
import { basename, fromNative } from '../lib/paths';
import { choose, reportError } from './ui';

interface WorkspaceState {
  roots: string[];
  trusted: boolean;
}

export const useWorkspace = create<WorkspaceState>(() => ({ roots: [], trusted: false }));

/** Paths that changed on disk. */
export const filesChanged = new Emitter<string[]>();
/** Emitted around a change of the set of roots so that features can save and restore state. */
export const workspaceClosing = new Emitter<string[]>();
export const workspaceOpened = new Emitter<string[]>();
export const trustChanged = new Emitter<boolean>();

export function workspaceName(roots = useWorkspace.getState().roots): string {
  if (!roots.length) return 'KittyCode';
  return roots.length === 1 ? basename(roots[0]!) : `${basename(roots[0]!)} (+${roots.length - 1})`;
}

function onChange(paths: string[]) {
  filesChanged.emit(paths);
  handleDiskChanges(paths).catch((error: unknown) => console.warn(error));
}

export async function requestTrust(): Promise<boolean> {
  const { roots, trusted } = useWorkspace.getState();
  if (trusted || !roots.length) return trusted;
  const answer = await choose(
    'Do you trust the authors of this folder?',
    `${roots.join('\n')}\n\nLanguage servers, debuggers, tasks and Git hooks can run code from the folder. ` +
      'Trust it only if you trust where it came from. Without trust you can still read and edit files.',
    [
      { id: 'no', label: 'Browse without trust' },
      { id: 'yes', label: 'Trust folder', primary: true },
    ],
  );
  if (answer !== 'yes') return false;
  await setTrust(true);
  return true;
}

export async function setTrust(trusted: boolean): Promise<void> {
  const info = await api.workspaceSetTrust(trusted);
  useWorkspace.setState({ trusted: info.trusted });
  trustChanged.emit(info.trusted);
}

export async function setRoots(roots: string[], ask = true): Promise<void> {
  const previous = useWorkspace.getState().roots;
  workspaceClosing.emit(previous);
  try {
    const info = await api.workspaceSet(roots, onChange);
    useWorkspace.setState({ roots: info.roots, trusted: info.trusted });
    workspaceOpened.emit(info.roots);
    if (ask && info.roots.length && !info.trusted) void requestTrust().catch(reportError);
  } catch (error) {
    reportError(error, 'Could not open the folder');
  }
}

async function pickFolder(title: string): Promise<string | null> {
  const folder = await open({ directory: true, multiple: false, title });
  return folder === null ? null : fromNative(folder);
}

export async function openFolderDialog(): Promise<void> {
  const folder = await pickFolder('Open Folder');
  if (folder) await setRoots([folder]);
}

export async function addFolderDialog(): Promise<void> {
  const folder = await pickFolder('Add Folder to Workspace');
  if (folder) await setRoots([...useWorkspace.getState().roots, folder]);
}

export async function removeFolder(root: string): Promise<void> {
  await setRoots(
    useWorkspace.getState().roots.filter((r) => r !== root),
    false,
  );
}

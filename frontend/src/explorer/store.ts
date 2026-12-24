/** Which folders are expanded and what they contain. */
import { create } from 'zustand';
import { api, type DirEntry } from '../ipc';
import { dirname, isInside } from '../lib/paths';
import { filesChanged, workspaceOpened } from '../state/workspace';

interface ExplorerState {
  children: Record<string, DirEntry[]>;
  expanded: Record<string, boolean>;
  selected: string | null;
  /** A row that is being renamed, or a new entry that is being named. */
  editing:
    { type: 'rename'; path: string } | { type: 'create'; parent: string; dir: boolean } | null;
  clipboard: { path: string; cut: boolean } | null;
}

export const useExplorer = create<ExplorerState>(() => ({
  children: {},
  expanded: {},
  selected: null,
  editing: null,
  clipboard: null,
}));

export async function loadFolder(path: string): Promise<void> {
  try {
    const entries = await api.listDir(path);
    useExplorer.setState((s) => ({ children: { ...s.children, [path]: entries } }));
  } catch {
    // The folder is gone.
    useExplorer.setState((s) => {
      const children = { ...s.children };
      delete children[path];
      const expanded = { ...s.expanded };
      delete expanded[path];
      return { children, expanded };
    });
  }
}

export async function setExpanded(path: string, open: boolean): Promise<void> {
  useExplorer.setState((s) => ({ expanded: { ...s.expanded, [path]: open } }));
  if (open && !useExplorer.getState().children[path]) await loadFolder(path);
}

export async function refreshExplorer(): Promise<void> {
  await Promise.all(Object.keys(useExplorer.getState().children).map(loadFolder));
}

export function collapseAll(roots: string[]): void {
  useExplorer.setState({ expanded: Object.fromEntries(roots.map((r) => [r, true])) });
}

/** Expands the folders above `path` and selects it. */
export async function revealInExplorer(path: string, roots: string[]): Promise<void> {
  const root = roots.find((r) => isInside(path, r));
  if (!root) return;
  const folders: string[] = [];
  for (let folder = dirname(path); isInside(folder, root); folder = dirname(folder)) {
    folders.unshift(folder);
    if (folder === root) break;
  }
  for (const folder of folders) await setExpanded(folder, true);
  useExplorer.setState({ selected: path });
}

export function initExplorer(): void {
  workspaceOpened.on((roots) => {
    useExplorer.setState((s) => ({
      expanded: {
        ...Object.fromEntries(
          Object.entries(s.expanded).filter(([p]) => roots.some((r) => isInside(p, r))),
        ),
        ...Object.fromEntries(roots.map((r) => [r, true])),
      },
      children: {},
      selected: null,
      editing: null,
    }));
    for (const [path, open] of Object.entries(useExplorer.getState().expanded))
      if (open) void loadFolder(path);
  });
  filesChanged.on((paths) => {
    const { children } = useExplorer.getState();
    const folders = new Set<string>();
    for (const path of paths) {
      if (children[dirname(path)]) folders.add(dirname(path));
      if (children[path]) folders.add(path);
    }
    for (const folder of folders) void loadFolder(folder);
  });
}

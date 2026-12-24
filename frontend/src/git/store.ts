/** Git status of the workspace's repository. */
import { create } from 'zustand';
import { api, type GitEntry, type GitStatus } from '../ipc';
import { errorMessage } from '../lib/errors';
import { join } from '../lib/paths';
import { setting } from '../settings/store';
import { log } from '../state/output';
import { filesChanged, useWorkspace, workspaceOpened } from '../state/workspace';

interface GitState {
  /** Folder of the workspace whose repository is shown. */
  root: string | null;
  /** Top level directory of that repository; status paths are relative to it. */
  top: string | null;
  status: GitStatus | null;
  error: string | null;
  busy: string | null;
  /** Changes whenever the status was read again, so views can reload what depends on it. */
  revision: number;
}

export const useGit = create<GitState>(() => ({
  root: null,
  top: null,
  status: null,
  error: null,
  busy: null,
  revision: 0,
}));

const empty = { top: null, status: null, error: null };

let running: Promise<void> | null = null;
let again = false;

async function read(): Promise<void> {
  const { root } = useGit.getState();
  if (!root || !setting.boolean('git.enabled')) return useGit.setState(empty);
  try {
    const top = await api.git.root(root);
    if (!top) return useGit.setState(empty);
    const status = await api.git.status(root);
    useGit.setState((s) => ({ top, status, error: null, revision: s.revision + 1 }));
  } catch (error) {
    const message = errorMessage(error);
    useGit.setState({ status: null, error: message });
    log('Git', message);
  }
}

/** Reads the status again. Calls made while one is running are merged into one more run. */
export function refreshGit(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await read();
    } while (again);
  })().finally(() => (running = null));
  return running;
}

export function selectRepository(root: string | null): Promise<void> {
  useGit.setState({ root, ...empty });
  return refreshGit();
}

export function absolutePath(entry: GitEntry): string {
  return join(useGit.getState().top ?? '', entry.path);
}

/** One letter and a CSS class describing how a file changed. */
export function decoration(entry: GitEntry): { letter: string; kind: string } {
  if (entry.conflicted) return { letter: '!', kind: 'conflict' };
  if (entry.untracked) return { letter: 'U', kind: 'added' };
  const code = entry.worktree !== '.' ? entry.worktree : entry.index;
  if (code === 'D') return { letter: 'D', kind: 'deleted' };
  if (code === 'A') return { letter: 'A', kind: 'added' };
  if (code === 'R') return { letter: 'R', kind: 'modified' };
  return { letter: 'M', kind: 'modified' };
}

export function initGit(): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void refreshGit(), 300);
  };
  filesChanged.on(later);
  workspaceOpened.on((roots) => void selectRepository(roots[0] ?? null));
  // Commits and checkouts made in a terminal only touch .git, which is not watched.
  window.addEventListener('focus', later);
  if (useWorkspace.getState().roots[0]) void selectRepository(useWorkspace.getState().roots[0]!);
}

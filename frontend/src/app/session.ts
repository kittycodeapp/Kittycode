/** Remembers which files were open per workspace and brings them back. */
import { openFile } from '../editor/actions';
import { disposeDocument, isDirty } from '../editor/documents';
import { allTabs, closeTab, useTabs } from '../editor/tabs';
import { api } from '../ipc';
import { isInside } from '../lib/paths';
import { workspaceClosing, workspaceOpened, useWorkspace } from '../state/workspace';

interface Session {
  files: string[];
  active: string | null;
}

const key = (roots: string[]) => `session:${[...roots].sort().join('|')}`;

function snapshot(): Session {
  const state = useTabs.getState();
  const group = state.groups[state.activeGroup];
  const files = allTabs(state)
    .filter((tab) => tab.kind === 'file' && tab.path)
    .map((tab) => tab.path!);
  return {
    files: [...new Set(files)],
    active: group?.tabs.find((t) => t.id === group.active)?.path ?? null,
  };
}

function save(roots: string[]): void {
  if (roots.length) void api.kvSet(key(roots), JSON.stringify(snapshot())).catch(console.warn);
}

/** Closes the unmodified tabs of files that belong to folders which are no longer open. */
function closeForeign(previous: string[], next: string[]): void {
  const inside = (path: string, roots: string[]) => roots.some((r) => isInside(path, r));
  for (const group of Object.values(useTabs.getState().groups)) {
    for (const tab of group.tabs) {
      if (!tab.path || !inside(tab.path, previous) || inside(tab.path, next)) continue;
      if (tab.docKey && isDirty(tab.docKey)) continue;
      closeTab(group.id, tab.id, false);
      if (tab.docKey && !allTabs().some((t) => t.docKey === tab.docKey))
        disposeDocument(tab.docKey);
    }
  }
}

async function restore(roots: string[]): Promise<void> {
  const saved = await api.kvGet(key(roots));
  if (!saved) return;
  const session = JSON.parse(saved) as Session;
  const open = new Set(allTabs().map((t) => t.path));
  for (const path of session.files) {
    // A file that has been deleted in the meantime is skipped silently.
    if (!open.has(path) && (await api.stamp(path))) await openFile(path);
  }
  if (session.active && (await api.stamp(session.active))) await openFile(session.active);
}

export function initSession(rememberWorkspace: boolean): void {
  let previous: string[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let restoring = false;

  workspaceClosing.on((roots) => {
    clearTimeout(timer);
    previous = roots;
    if (!restoring) save(roots);
  });
  workspaceOpened.on((roots) => {
    restoring = true;
    clearTimeout(timer);
    closeForeign(previous, roots);
    if (rememberWorkspace) void api.kvSet('lastWorkspace', JSON.stringify(roots));
    restore(roots)
      .catch((error: unknown) => console.warn('session not restored', error))
      .finally(() => (restoring = false));
  });
  useTabs.subscribe(() => {
    if (restoring) return;
    clearTimeout(timer);
    timer = setTimeout(() => save(useWorkspace.getState().roots), 500);
  });
}

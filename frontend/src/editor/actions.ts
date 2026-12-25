/** What users do with files: open, save, close and compare. */
import { open, save } from '@tauri-apps/plugin-dialog';
import { api } from '../ipc';
import { errorKind, errorMessage } from '../lib/errors';
import { basename, join, fromNative } from '../lib/paths';
import { setting } from '../settings/store';
import { choose, reportError } from '../state/ui';
import { useWorkspace } from '../state/workspace';
import {
  allDocuments,
  createUntitled,
  disposeDocument,
  documentTitle,
  getDocument,
  isDirty,
  openDocument,
  reloadDocument,
  saveDocumentAs,
  writeDocument,
  type Doc,
} from './documents';
import { allEditors, revealPosition } from './instances';
import {
  activeTab,
  allTabs,
  closeTab,
  openTab,
  replaceTab,
  splitGroup,
  takeClosedTab,
  useTabs,
  type Tab,
} from './tabs';

export interface OpenOptions {
  preview?: boolean;
  groupId?: string;
  line?: number;
  column?: number;
  endColumn?: number;
}

const fileTab = (doc: Doc): Tab => ({
  id: `file:${doc.key}`,
  kind: 'file',
  title: documentTitle(doc),
  docKey: doc.key,
  path: doc.path ?? undefined,
});

export async function openFile(path: string, options: OpenOptions = {}): Promise<void> {
  try {
    const doc = await openDocument(path);
    openTab(fileTab(doc), options);
    if (options.line) revealPosition(doc.model, options.line, options.column, options.endColumn);
  } catch (error) {
    const kind = errorKind(error);
    if (kind === 'binary' || kind === 'tooLarge') {
      openTab(
        {
          id: `binary:${path}`,
          kind: 'binary',
          title: basename(path),
          path,
          detail: errorMessage(error),
        },
        options,
      );
    } else reportError(error, `Could not open ${basename(path)}`);
  }
}

export async function openFileDialog(): Promise<void> {
  const paths = await open({ multiple: true, title: 'Open File' });
  for (const path of paths ?? []) await openFile(fromNative(path));
}

export async function newUntitled(): Promise<void> {
  openTab(fileTab(await createUntitled()));
}

export function openPage(kind: 'settings' | 'keybindings' | 'welcome'): void {
  const titles = { settings: 'Settings', keybindings: 'Keyboard Shortcuts', welcome: 'Welcome' };
  openTab({ id: kind, kind, title: titles[kind] });
}

/** The page of an extension, installed or not. `detail` is its id. */
export function openExtensionPage(id: string, name: string): void {
  openTab({ id: `extension:${id}`, kind: 'extension', title: name, detail: id }, { preview: true });
}

export function openDiff(id: string, title: string, diff: Tab['diff'], path?: string): void {
  openTab({ id: `diff:${id}`, kind: 'diff', title, diff, path, docKey: diff?.modifiedKey });
}

async function formatBeforeSave(doc: Doc) {
  if (!setting.boolean('editor.formatOnSave')) return;
  const editor = allEditors().find((e) => e.getModel() === doc.model);
  try {
    await editor?.getAction('editor.action.formatDocument')?.run();
  } catch (error) {
    console.warn('format on save failed', error);
  }
}

/** Returns false when the user cancelled or the save failed. */
export async function saveDoc(doc: Doc, options: { saveAs?: boolean } = {}): Promise<boolean> {
  try {
    if (!doc.path || options.saveAs) {
      const root = useWorkspace.getState().roots[0];
      const suggested = doc.path ?? (root ? join(root, documentTitle(doc)) : undefined);
      const chosen = await save({ defaultPath: suggested, title: 'Save As' });
      if (!chosen) return false;
      const target = fromNative(chosen);
      await formatBeforeSave(doc);
      const saved = await saveDocumentAs(doc, target);
      if (saved !== doc) {
        replaceTab(`file:${doc.key}`, fileTab(saved));
        // An untitled buffer has moved to its file; a saved-as original keeps its edits closed.
        if (!allTabs().some((t) => t.docKey === doc.key)) disposeDocument(doc.key);
      }
      return true;
    }
    await formatBeforeSave(doc);
    await writeDocument(doc);
    return true;
  } catch (error) {
    if (errorKind(error) === 'conflict') await resolveConflict(doc);
    else reportError(error, `Could not save ${documentTitle(doc)}`);
    return !isDirty(doc.key);
  }
}

export async function compareWithDisk(doc: Doc): Promise<void> {
  if (!doc.path) return;
  const file = await api.readFile(doc.path);
  openDiff(
    `disk:${doc.key}`,
    `${documentTitle(doc)} (on disk ↔ editor)`,
    { original: file.content, modifiedKey: doc.key, language: doc.model.getLanguageId() },
    doc.path,
  );
}

export async function resolveConflict(doc: Doc): Promise<void> {
  const answer = await choose(
    `${documentTitle(doc)} changed on disk`,
    'Another program changed this file since you opened it.',
    [
      { id: 'cancel', label: 'Cancel' },
      { id: 'compare', label: 'Compare' },
      { id: 'reload', label: 'Discard my changes', danger: true },
      { id: 'overwrite', label: 'Overwrite file', primary: true },
    ],
  );
  try {
    if (answer === 'compare') await compareWithDisk(doc);
    else if (answer === 'reload') await reloadDocument(doc);
    else if (answer === 'overwrite') await writeDocument(doc, true);
  } catch (error) {
    reportError(error);
  }
}

export async function saveActive(saveAs = false): Promise<void> {
  const key = activeTab()?.docKey;
  const doc = key ? getDocument(key) : undefined;
  if (doc) await saveDoc(doc, { saveAs });
}

export async function saveAll(): Promise<boolean> {
  for (const doc of allDocuments()) {
    if (isDirty(doc.key) && !(await saveDoc(doc))) return false;
  }
  return true;
}

function releaseUnused(docKey: string | undefined) {
  if (docKey && !allTabs().some((tab) => tab.docKey === docKey)) disposeDocument(docKey);
}

/** Closes a tab, asking about unsaved changes when it is the last view of a document. */
export async function requestCloseTab(groupId: string, tabId: string): Promise<boolean> {
  const tab = useTabs.getState().groups[groupId]?.tabs.find((t) => t.id === tabId);
  if (!tab) return true;
  const doc = tab.docKey ? getDocument(tab.docKey) : undefined;
  const lastView = allTabs().filter((t) => t.docKey === tab.docKey).length === 1;
  if (doc && lastView && isDirty(doc.key)) {
    const answer = await choose(
      `Save changes to ${documentTitle(doc)}?`,
      'Your changes are lost if you do not save them.',
      [
        { id: 'cancel', label: 'Cancel' },
        { id: 'discard', label: "Don't Save", danger: true },
        { id: 'save', label: 'Save', primary: true },
      ],
    );
    if (answer !== 'save' && answer !== 'discard') return false;
    if (answer === 'save' && !(await saveDoc(doc))) return false;
  }
  // Untitled and diff tabs cannot be reopened from disk.
  closeTab(groupId, tabId, tab.kind !== 'diff' && !tab.docKey?.startsWith('untitled:'));
  releaseUnused(tab.docKey);
  return true;
}

export async function closeActiveTab(): Promise<void> {
  const { activeGroup, groups } = useTabs.getState();
  const tab = groups[activeGroup]?.active;
  if (tab) await requestCloseTab(activeGroup, tab);
}

export async function closeAllTabs(): Promise<boolean> {
  for (const group of Object.values(useTabs.getState().groups)) {
    for (const tab of group.tabs) {
      if (!(await requestCloseTab(group.id, tab.id))) return false;
    }
  }
  return true;
}

export async function reopenClosedTab(): Promise<void> {
  const tab = takeClosedTab();
  if (!tab) return;
  if (tab.path && (tab.kind === 'file' || tab.kind === 'binary')) await openFile(tab.path);
  else openTab(tab);
}

/** Asks before the window goes away with unsaved work. */
export async function confirmClose(): Promise<boolean> {
  const dirty = allDocuments().filter((doc) => isDirty(doc.key));
  if (!dirty.length) return true;
  const answer = await choose(
    `Save changes to ${dirty.length === 1 ? documentTitle(dirty[0]!) : `${dirty.length} files`}?`,
    'Your changes are lost if you do not save them.',
    [
      { id: 'cancel', label: 'Cancel' },
      { id: 'discard', label: "Don't Save", danger: true },
      { id: 'save', label: 'Save All', primary: true },
    ],
  );
  if (answer === 'discard') return true;
  return answer === 'save' && (await saveAll());
}

/** Keeps tabs pointing at files that were renamed or moved in the explorer. */
export async function followRename(from: string, to: string): Promise<void> {
  const affected = allDocuments().filter(
    (doc) => doc.path === from || doc.path?.startsWith(`${from}/`),
  );
  for (const doc of affected) {
    const path = to + doc.path!.slice(from.length);
    const value = doc.model.getValue();
    const dirty = isDirty(doc.key);
    const next = await openDocument(path);
    if (dirty) next.model.setValue(value);
    replaceTab(`file:${doc.key}`, fileTab(next));
    disposeDocument(doc.key);
  }
}

export async function openToSide(path: string): Promise<void> {
  if (activeTab()) splitGroup('row');
  await openFile(path);
}

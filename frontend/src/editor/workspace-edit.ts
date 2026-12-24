/** Applies a server's edit across files. Changed files stay unsaved, in background tabs. */
import * as monaco from 'monaco-editor';
import type { TextEdit, WorkspaceEdit } from 'vscode-languageserver-protocol';
import { api } from '../ipc';
import { fromRange } from '../lsp/convert';
import { followRename } from './actions';
import { documentTitle, openDocument } from './documents';
import { addBackgroundTab } from './tabs';

async function editFile(uri: string, edits: TextEdit[]): Promise<void> {
  const doc = await openDocument(monaco.Uri.parse(uri).path);
  addBackgroundTab({
    id: `file:${doc.key}`,
    kind: 'file',
    title: documentTitle(doc),
    docKey: doc.key,
    path: doc.path ?? undefined,
  });
  doc.model.pushStackElement();
  doc.model.pushEditOperations(
    [],
    edits.map((edit) => ({ range: fromRange(edit.range), text: edit.newText })),
    () => null,
  );
  doc.model.pushStackElement();
}

export async function applyWorkspaceEdit(edit: WorkspaceEdit): Promise<boolean> {
  if (edit.documentChanges) {
    for (const change of edit.documentChanges) {
      if (!('kind' in change)) {
        await editFile(change.textDocument.uri, change.edits as TextEdit[]);
      } else if (change.kind === 'create') {
        const path = monaco.Uri.parse(change.uri).path;
        if (!(await api.stamp(path))) await api.createFile(path);
      } else if (change.kind === 'rename') {
        const from = monaco.Uri.parse(change.oldUri).path;
        const to = monaco.Uri.parse(change.newUri).path;
        await api.rename(from, to);
        await followRename(from, to);
      } else {
        await api.trash(monaco.Uri.parse(change.uri).path);
      }
    }
  } else {
    for (const [uri, edits] of Object.entries(edit.changes ?? {})) await editFile(uri, edits);
  }
  return true;
}

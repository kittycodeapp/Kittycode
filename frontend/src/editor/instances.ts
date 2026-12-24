/** Live Monaco editors, one per group, and features that attach to every editor. */
import type * as monaco from 'monaco-editor';
import { Emitter } from '../lib/emitter';
import { useTabs } from './tabs';

export type CodeEditorInstance = monaco.editor.IStandaloneCodeEditor;

type Attachment = (editor: CodeEditorInstance) => () => void;

const editors = new Map<string, CodeEditorInstance>();
const attachments: Attachment[] = [];
export const cursorMoved = new Emitter<CodeEditorInstance>();

export function addEditorFeature(attach: Attachment): void {
  attachments.push(attach);
}

export function registerEditor(groupId: string, editor: CodeEditorInstance): () => void {
  editors.set(groupId, editor);
  const cleanups = attachments.map((attach) => attach(editor));
  return () => {
    editors.delete(groupId);
    for (const cleanup of cleanups) cleanup();
  };
}

export function activeEditor(): CodeEditorInstance | undefined {
  return editors.get(useTabs.getState().activeGroup);
}

export function allEditors(): CodeEditorInstance[] {
  return [...editors.values()];
}

/** Moves the cursor in the active editor and scrolls it into view. */
export function revealPosition(line: number, column = 1, endColumn = column): void {
  // The editor for a newly opened tab exists after the next render.
  requestAnimationFrame(() => {
    const editor = activeEditor();
    if (!editor) return;
    editor.setSelection({
      startLineNumber: line,
      startColumn: column,
      endLineNumber: line,
      endColumn,
    });
    editor.revealLineInCenterIfOutsideViewport(line);
    editor.focus();
  });
}

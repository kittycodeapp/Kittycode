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

interface Reveal {
  model: monaco.editor.ITextModel;
  line: number;
  column: number;
  endColumn: number;
}

let pending: Reveal | null = null;

/** Carries out a requested jump once the editor shows the document it is meant for. */
export function applyReveal(editor = activeEditor()): void {
  if (!editor || !pending || editor.getModel() !== pending.model) return;
  const { line, column, endColumn } = pending;
  pending = null;
  editor.setSelection({
    startLineNumber: line,
    startColumn: column,
    endLineNumber: line,
    endColumn,
  });
  editor.focus();
  // A new editor has no size yet, so scrolling waits for the next frame.
  requestAnimationFrame(() => editor.revealLineInCenterIfOutsideViewport(line));
}

/** Moves the cursor in the editor that shows `model`, now or as soon as it does. */
export function revealPosition(
  model: monaco.editor.ITextModel,
  line: number,
  column = 1,
  endColumn = column,
): void {
  pending = { model, line, column, endColumn };
  applyReveal();
}

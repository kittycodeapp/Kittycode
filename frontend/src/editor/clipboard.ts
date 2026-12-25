/**
 * Cut, copy, paste and select all for the menu bar. They act on whatever had the keyboard: the
 * terminal, a text field or the editor. The keys themselves need none of this.
 */
import { readText, writeText } from '@tauri-apps/plugin-clipboard-manager';
import { activeSession, copySelection, pasteClipboard } from '../terminal/store';
import { activeEditor } from './instances';

export type ClipboardAction = 'cut' | 'copy' | 'paste' | 'selectAll';

/** A text field, as opposed to the hidden one the editor types into. */
function focusedField(): HTMLInputElement | HTMLTextAreaElement | null {
  const element = document.activeElement;
  if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return null;
  return element.matches('.inputarea, .ime-text-area, .xterm-helper-textarea') ? null : element;
}

/** The last copy that took whole lines, which are pasted as lines again. */
let lines: string | null = null;

export async function clipboardAction(action: ClipboardAction): Promise<void> {
  if (document.activeElement?.classList.contains('xterm-helper-textarea')) {
    if (action === 'copy') await copySelection();
    else if (action === 'paste') await pasteClipboard();
    else if (action === 'selectAll') activeSession()?.term.selectAll();
    return;
  }
  const field = focusedField();
  if (field) {
    if (action === 'selectAll') field.select();
    else if (action === 'paste') document.execCommand('insertText', false, await readText());
    else document.execCommand(action);
    return;
  }

  const editor = activeEditor();
  const model = editor?.getModel();
  if (!editor || !model) return;
  editor.focus();
  if (action === 'selectAll') return editor.setSelection(model.getFullModelRange());
  if (action === 'paste') {
    const text = await readText();
    return editor.trigger('keyboard', 'paste', { text, pasteOnNewLine: text === lines });
  }

  const eol = model.getEOL();
  const selections = editor.getSelections() ?? [];
  // With nothing selected, the whole line is taken, as the keys do.
  const whole = selections.every((selection) => selection.isEmpty());
  const parts = selections.map((selection) =>
    selection.isEmpty()
      ? model.getLineContent(selection.startLineNumber) + eol
      : model.getValueInRange(selection),
  );
  const text = parts.join(whole ? '' : eol);
  lines = whole ? text : null;
  await writeText(text);
  if (action === 'cut') editor.trigger('keyboard', 'cut', null);
}

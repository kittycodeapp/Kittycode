/**
 * Read-only models for files that are not open, so that Monaco's peek views can show the
 * places a language server points to. They are replaced on the next request.
 */
import * as monaco from 'monaco-editor';
import { api } from '../ipc';
import { ensureHighlighting } from './highlighter';
import { languageFor } from './languages';
import { uriPath } from '../lib/paths';

const LIMIT = 40;
let owned: monaco.editor.ITextModel[] = [];

export async function ensurePreviewModels(uris: monaco.Uri[]): Promise<void> {
  const missing = new Map<string, monaco.Uri>();
  for (const uri of uris)
    if (uri.scheme === 'file' && !monaco.editor.getModel(uri)) missing.set(uri.toString(), uri);
  if (!missing.size) return;
  for (const model of owned)
    if (!model.isDisposed() && !model.isAttachedToEditor()) model.dispose();
  owned = owned.filter((model) => !model.isDisposed());
  for (const uri of [...missing.values()].slice(0, LIMIT)) {
    try {
      const file = await api.readFile(uriPath(uri));
      const language = languageFor(uriPath(uri));
      await ensureHighlighting(language);
      if (!monaco.editor.getModel(uri))
        owned.push(monaco.editor.createModel(file.content, language, uri));
    } catch {
      // Binary or unreadable files are left out of the preview.
    }
  }
}

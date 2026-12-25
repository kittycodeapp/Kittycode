/** Open text documents. One Monaco model per file, shared by every tab that shows it. */
import * as monaco from 'monaco-editor';
import { create } from 'zustand';
import { api, type TextFile } from '../ipc';
import { Emitter } from '../lib/emitter';
import { errorKind } from '../lib/errors';
import { basename } from '../lib/paths';
import { setting } from '../settings/store';
import { ensureHighlighting } from './highlighter';
import { languageFor } from './languages';

export interface Doc {
  /** The path, or `untitled:N` for a file that was never saved. */
  key: string;
  path: string | null;
  model: monaco.editor.ITextModel;
  savedVersion: number;
  stamp: string | null;
  bom: boolean;
  readonly: boolean;
}

interface DocumentFlags {
  dirty: Record<string, boolean>;
  /** Changed on disk while there are unsaved edits. */
  conflicts: Record<string, boolean>;
}

export const useDocuments = create<DocumentFlags>(() => ({ dirty: {}, conflicts: {} }));

export const documentOpened = new Emitter<Doc>();
export const documentSaved = new Emitter<Doc>();
export const documentClosed = new Emitter<Doc>();

const documents = new Map<string, Doc>();
const loading = new Map<string, Promise<Doc>>();
let untitled = 0;

export const getDocument = (key: string) => documents.get(key);
export const allDocuments = () => [...documents.values()];
export const isDirty = (key: string) => useDocuments.getState().dirty[key] === true;

export function findDocument(model: monaco.editor.ITextModel): Doc | undefined {
  return allDocuments().find((doc) => doc.model === model);
}

function setFlag(flag: keyof DocumentFlags, key: string, value: boolean) {
  if ((useDocuments.getState()[flag][key] === true) === value) return;
  useDocuments.setState((state) => {
    const next = { ...state[flag] };
    if (value) next[key] = true;
    else delete next[key];
    return { [flag]: next };
  });
}

function register(doc: Doc): Doc {
  documents.set(doc.key, doc);
  doc.model.onDidChangeContent(() =>
    setFlag('dirty', doc.key, doc.model.getAlternativeVersionId() !== doc.savedVersion),
  );
  documentOpened.emit(doc);
  return doc;
}

function applyIndentation(model: monaco.editor.ITextModel) {
  const insertSpaces = setting.boolean('editor.insertSpaces');
  const tabSize = setting.number('editor.tabSize');
  if (setting.boolean('editor.detectIndentation')) model.detectIndentation(insertSpaces, tabSize);
  else model.updateOptions({ insertSpaces, tabSize, indentSize: tabSize });
}

async function createModel(text: string, language: string, uri?: monaco.Uri) {
  await ensureHighlighting(language);
  const existing = uri && monaco.editor.getModel(uri);
  if (existing) existing.dispose();
  const model = monaco.editor.createModel(text, language, uri);
  applyIndentation(model);
  return model;
}

async function load(path: string): Promise<Doc> {
  const file = await api.readFile(path);
  const large = file.content.length > setting.number('editor.largeFileThreshold') * 1024;
  const language = large ? 'plaintext' : languageFor(path);
  const model = await createModel(file.content, language, monaco.Uri.file(path));
  model.setEOL(
    file.eol === 'crlf' ? monaco.editor.EndOfLineSequence.CRLF : monaco.editor.EndOfLineSequence.LF,
  );
  return register({
    key: path,
    path,
    model,
    savedVersion: model.getAlternativeVersionId(),
    stamp: file.stamp,
    bom: file.bom,
    readonly: file.readonly,
  });
}

export function openDocument(path: string): Promise<Doc> {
  const open = documents.get(path);
  if (open) return Promise.resolve(open);
  let pending = loading.get(path);
  if (!pending) {
    pending = load(path).finally(() => loading.delete(path));
    loading.set(path, pending);
  }
  return pending;
}

export async function createUntitled(language = 'plaintext', content = ''): Promise<Doc> {
  const key = `untitled:Untitled-${++untitled}`;
  const model = await createModel(content, language);
  return register({
    key,
    path: null,
    model,
    savedVersion: model.getAlternativeVersionId(),
    stamp: null,
    bom: false,
    readonly: false,
  });
}

export async function setDocumentLanguage(doc: Doc, language: string): Promise<void> {
  await ensureHighlighting(language);
  // Language clients treat this as closing and reopening the document.
  documentClosed.emit(doc);
  monaco.editor.setModelLanguage(doc.model, language);
  documentOpened.emit(doc);
}

export function documentTitle(doc: Doc): string {
  return doc.path ? basename(doc.path) : doc.key.slice('untitled:'.length);
}

/** Applies the whitespace settings as one undoable edit. */
function tidy(model: monaco.editor.ITextModel) {
  const edits: monaco.editor.IIdentifiedSingleEditOperation[] = [];
  if (setting.boolean('files.trimTrailingWhitespace')) {
    for (let line = 1; line <= model.getLineCount(); line++) {
      const text = model.getLineContent(line);
      const trimmed = text.replace(/[ \t]+$/, '').length;
      if (trimmed < text.length)
        edits.push({
          range: new monaco.Range(line, trimmed + 1, line, text.length + 1),
          text: '',
        });
    }
  }
  if (setting.boolean('files.insertFinalNewline')) {
    const last = model.getLineCount();
    const column = model.getLineMaxColumn(last);
    if (column > 1 && model.getLineContent(last).trim() !== '')
      edits.push({ range: new monaco.Range(last, column, last, column), text: model.getEOL() });
  }
  if (edits.length) {
    model.pushStackElement();
    model.pushEditOperations([], edits, () => null);
    model.pushStackElement();
  }
}

const turns = new WeakMap<Doc, Promise<unknown>>();

/**
 * Saving a document and looking at its file happen one after the other. A save's stamp is known
 * only once its reply is here: whoever looked before that would take the save for someone else's.
 */
function inTurn<T>(doc: Doc, work: () => Promise<T>): Promise<T> {
  const turn = (turns.get(doc) ?? Promise.resolve()).then(work, work);
  turns.set(doc, turn);
  return turn;
}

/** Writes the document. `overwrite` ignores changes made on disk by others. */
export function writeDocument(doc: Doc, overwrite = false): Promise<void> {
  return inTurn(doc, () => write(doc, overwrite));
}

async function write(doc: Doc, overwrite: boolean): Promise<void> {
  if (!doc.path) throw new Error('untitled documents need a path');
  // Closed without saving while an earlier save was still on its way.
  if (doc.model.isDisposed()) return;
  tidy(doc.model);
  const version = doc.model.getAlternativeVersionId();
  try {
    doc.stamp = await api.writeFile(
      doc.path,
      doc.model.getValue(),
      doc.bom,
      overwrite ? null : doc.stamp,
      setting.boolean('privacy.localHistory'),
    );
  } catch (error) {
    if (errorKind(error) === 'conflict') setFlag('conflicts', doc.key, true);
    throw error;
  }
  doc.savedVersion = version;
  setFlag('dirty', doc.key, doc.model.getAlternativeVersionId() !== version);
  setFlag('conflicts', doc.key, false);
  documentSaved.emit(doc);
}

/** Saves an untitled or existing document under a new path and returns the new document. */
export async function saveDocumentAs(doc: Doc, path: string): Promise<Doc> {
  if (path === doc.path) {
    await writeDocument(doc, true);
    return doc;
  }
  const history = setting.boolean('privacy.localHistory');
  await api.writeFile(path, doc.model.getValue(), doc.bom, null, history);
  const open = documents.get(path);
  if (open) await reloadDocument(open);
  return openDocument(path);
}

function replaceContent(doc: Doc, file: TextFile) {
  if (doc.model.getValue() !== file.content) {
    doc.model.pushStackElement();
    doc.model.pushEditOperations(
      [],
      [{ range: doc.model.getFullModelRange(), text: file.content }],
      () => null,
    );
    doc.model.pushStackElement();
  }
  doc.stamp = file.stamp;
  doc.bom = file.bom;
  doc.savedVersion = doc.model.getAlternativeVersionId();
  setFlag('dirty', doc.key, false);
  setFlag('conflicts', doc.key, false);
}

export async function reloadDocument(doc: Doc): Promise<void> {
  if (doc.path) replaceContent(doc, await api.readFile(doc.path));
}

/** Reacts to files changing outside the editor. */
export async function handleDiskChanges(paths: string[]): Promise<void> {
  for (const path of paths) {
    const doc = documents.get(path);
    if (!doc) continue;
    await inTurn(doc, async () => {
      const stamp = await api.stamp(path);
      // Our own saves arrive here too; their stamp already matches.
      if (stamp === null || stamp === doc.stamp || doc.model.isDisposed()) return;
      if (isDirty(doc.key)) setFlag('conflicts', doc.key, true);
      else await reloadDocument(doc).catch((error: unknown) => console.warn(error));
    });
  }
}

export function disposeDocument(key: string): void {
  const doc = documents.get(key);
  if (!doc) return;
  documents.delete(key);
  setFlag('dirty', key, false);
  setFlag('conflicts', key, false);
  documentClosed.emit(doc);
  doc.model.dispose();
}

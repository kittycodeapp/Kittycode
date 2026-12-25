/**
 * Runs extension code, one worker each, and answers its requests. Everything that arrives
 * from a worker is untrusted: the extension is identified by the worker the message came from,
 * never by the message, and every request is checked against the approved permissions.
 */
import * as monaco from 'monaco-editor';
import { documentSaved, findDocument, type Doc } from '../editor/documents';
import { activeEditor } from '../editor/instances';
import { api, type InstalledExtension, type Permission } from '../ipc';
import { errorMessage } from '../lib/errors';
import { join, fromNative, isAbsolute } from '../lib/paths';
import { useExtensionSettings } from '../settings/schema';
import { setting } from '../settings/store';
import { log } from '../state/output';
import { notify } from '../state/ui';
import { useWorkspace } from '../state/workspace';
import bootstrap from './bootstrap.js?raw';
import { contributedSettings } from './manifest';

const ACTIVATION_TIMEOUT = 10_000;
const MAX_TEXT = 500;

interface Running {
  extension: InstalledExtension;
  worker: Worker;
  events: Set<string>;
  executions: Map<number, (error?: string) => void>;
  timer: ReturnType<typeof setTimeout>;
  activated: boolean;
}

const running = new Map<string, Running>();
let nextExecution = 0;
/** Told when an extension could not be activated or crashed. */
let onFailure: (id: string, reason: string) => void = () => {};

export function onExtensionFailure(listener: typeof onFailure): void {
  onFailure = listener;
}

const channel = (extension: InstalledExtension) => `Extension: ${extension.manifest.displayName}`;

/** The extension's file runs inside a function, with a CommonJS style `exports`. */
function workerSource(code: string): string {
  return `${bootstrap}
(() => {
const module = { exports: {} };
(function (purrsmith, module, exports) {
${code}
})(self.purrsmith, module, module.exports);
self.__activate(module.exports);
})();`;
}

export const isRunning = (id: string) => running.has(id);

export async function startExtension(extension: InstalledExtension): Promise<void> {
  const { id, manifest } = extension;
  if (running.has(id) || !manifest.main) return;
  const code = await api.ext.readAsset(id, manifest.main);
  if (running.has(id)) return;
  const url = URL.createObjectURL(new Blob([workerSource(code)], { type: 'text/javascript' }));
  const worker = new Worker(url, { name: id });
  const entry: Running = {
    extension,
    worker,
    events: new Set(),
    executions: new Map(),
    timer: setTimeout(() => fail(entry, 'did not finish activating'), ACTIVATION_TIMEOUT),
    activated: false,
  };
  running.set(id, entry);
  worker.onmessage = ({ data }) => void receive(entry, data);
  worker.onerror = (event) => {
    event.preventDefault();
    const reason = event.message || 'the script could not be run';
    // A broken extension is stopped; a later stray error is only recorded.
    if (entry.activated) log(channel(extension), reason);
    else fail(entry, reason);
  };
  // The worker has its copy once it has started; the URL is only needed until then.
  setTimeout(() => URL.revokeObjectURL(url), ACTIVATION_TIMEOUT);
}

export function stopExtension(id: string): void {
  const entry = running.get(id);
  if (!entry) return;
  running.delete(id);
  clearTimeout(entry.timer);
  entry.worker.terminate();
  for (const done of entry.executions.values()) done('the extension was stopped');
  entry.executions.clear();
}

export const runningIds = () => [...running.keys()];

export const runningVersion = (id: string) => running.get(id)?.extension.manifest.version;

function fail(entry: Running, reason: string): void {
  const { id } = entry.extension;
  if (running.get(id) !== entry) return;
  log(channel(entry.extension), `stopped: ${reason}`);
  stopExtension(id);
  onFailure(id, reason);
}

export function executeExtensionCommand(id: string, command: string): Promise<void> {
  const entry = running.get(id);
  if (!entry) return Promise.reject(new Error('The extension is not running.'));
  const execution = ++nextExecution;
  return new Promise((resolve, reject) => {
    entry.executions.set(execution, (error) =>
      error === undefined ? resolve() : reject(new Error(error)),
    );
    entry.worker.postMessage({ type: 'execute', id: execution, command });
  });
}

interface Incoming {
  type?: unknown;
  id?: unknown;
  method?: unknown;
  params?: unknown;
  text?: unknown;
  error?: unknown;
}

async function receive(entry: Running, message: Incoming): Promise<void> {
  if (running.get(entry.extension.id) !== entry || !message) return;
  const text = (value: unknown) => (typeof value === 'string' ? value.slice(0, MAX_TEXT * 4) : '');
  switch (message.type) {
    case 'activated':
      clearTimeout(entry.timer);
      entry.activated = true;
      break;
    case 'failed':
      fail(entry, text(message.error));
      break;
    case 'log':
      log(channel(entry.extension), text(message.text));
      break;
    case 'done': {
      const done = entry.executions.get(Number(message.id));
      entry.executions.delete(Number(message.id));
      done?.(message.error === undefined ? undefined : text(message.error));
      break;
    }
    case 'request': {
      const reply = { type: 'response', id: message.id };
      try {
        const params = Array.isArray(message.params) ? message.params : [];
        if (typeof message.method !== 'string' || params.some((p) => typeof p !== 'string'))
          throw new Error('malformed request');
        const result = await handle(entry, message.method, params as string[]);
        entry.worker.postMessage({ ...reply, result });
      } catch (error) {
        entry.worker.postMessage({ ...reply, error: errorMessage(error) });
      }
      break;
    }
  }
}

function demand(entry: Running, permission: Permission): void {
  // A running extension is enabled, and enabling approved exactly the listed permissions.
  if (!entry.extension.manifest.permissions.includes(permission))
    throw new Error(`permission denied: the extension did not ask for "${permission}"`);
}

function activeDocument() {
  const editor = activeEditor();
  const model = editor?.getModel();
  const doc = model ? findDocument(model) : undefined;
  return editor && model && doc ? { editor, model, doc } : null;
}

function inWorkspace(given: string): string {
  const path = fromNative(given);
  if (isAbsolute(path)) return path;
  const [root] = useWorkspace.getState().roots;
  if (!root) throw new Error('No folder is open.');
  return join(root, path);
}

async function replace(entry: Running, range: 'selection' | 'document', text: string) {
  demand(entry, 'editor.write');
  const active = activeDocument();
  if (!active) throw new Error('No file is being edited.');
  const { editor, model, doc } = active;
  // Refuses files outside the folder, such as the IDE's own settings, and Git internals.
  if (doc.path) await api.ext.checkEdit(entry.extension.id, doc.path);
  if (editor.getModel() !== model) throw new Error('The editor moved on to another file.');
  const target = range === 'document' ? model.getFullModelRange() : editor.getSelection()!;
  editor.pushUndoStop();
  editor.executeEdits(entry.extension.id, [{ range: target, text, forceMoveMarkers: true }]);
  editor.pushUndoStop();
}

async function handle(entry: Running, method: string, params: string[]): Promise<unknown> {
  const { id } = entry.extension;
  const [first = '', second = ''] = params;
  switch (method) {
    case 'window.showMessage': {
      demand(entry, 'notifications');
      const kind = first === 'error' || first === 'warning' ? first : 'info';
      notify(`${entry.extension.manifest.displayName}: ${second.slice(0, MAX_TEXT)}`, kind);
      return null;
    }
    case 'editor.getActiveDocument': {
      demand(entry, 'editor.read');
      const active = activeDocument();
      if (!active) return null;
      const selection = active.editor.getSelection() ?? new monaco.Selection(1, 1, 1, 1);
      return {
        path: active.doc.path,
        languageId: active.model.getLanguageId(),
        text: active.model.getValue(),
        selectedText: active.model.getValueInRange(selection),
        selection: {
          start: { line: selection.startLineNumber, column: selection.startColumn },
          end: { line: selection.endLineNumber, column: selection.endColumn },
        },
      };
    }
    case 'editor.replaceSelection':
      return replace(entry, 'selection', first);
    case 'editor.replaceDocument':
      return replace(entry, 'document', first);
    // Permission and path are checked by the backend for these two.
    case 'workspace.readFile':
      return api.ext.readWorkspace(id, inWorkspace(first));
    case 'workspace.writeFile':
      return api.ext.writeWorkspace(id, inWorkspace(first), second);
    case 'configuration.get': {
      // Only what this extension declared, never a setting of the IDE or of another one.
      const own = contributedSettings(entry.extension).some(({ key }) => key === first);
      const listed = useExtensionSettings.getState().definitions.some(({ key }) => key === first);
      if (!own || !listed) throw new Error('An extension can only read its own settings.');
      return setting.get(first);
    }
    case 'events.subscribe':
      demand(entry, 'editor.read');
      entry.events.add(first);
      return null;
    default:
      throw new Error(`unknown request "${method}"`);
  }
}

export function initExtensionEvents(): void {
  documentSaved.on((doc: Doc) => {
    for (const { events, worker } of running.values())
      if (events.has('didSaveDocument'))
        worker.postMessage({
          type: 'event',
          name: 'didSaveDocument',
          payload: { path: doc.path, languageId: doc.model.getLanguageId() },
        });
  });
}

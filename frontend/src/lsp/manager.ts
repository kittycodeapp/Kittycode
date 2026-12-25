/** Starts language servers for the documents that are open, and keeps them informed. */
import * as monaco from 'monaco-editor';
import type { Diagnostic } from 'vscode-languageserver-protocol';
import { create } from 'zustand';
import {
  allDocuments,
  documentClosed,
  documentOpened,
  documentSaved,
  type Doc,
} from '../editor/documents';
import { lspLanguageId } from '../editor/languages';
import { setBuiltinTypeScript } from '../editor/setup';
import { applyWorkspaceEdit } from '../editor/workspace-edit';
import { api, type DetectedServer } from '../ipc';
import { errorMessage } from '../lib/errors';
import { basename, uriPath } from '../lib/paths';
import { setting, useSettings } from '../settings/store';
import { log } from '../state/output';
import { setExternalProblems } from '../state/problems';
import { notify, reportError } from '../state/ui';
import { filesChanged, trustChanged, useWorkspace, workspaceOpened } from '../state/workspace';
import { LanguageClient } from './client';
import { normalizeUri, toMarker, toRange } from './convert';
import { startProcess } from '../transport/process';
import { registerProviders } from './providers';

export type ServerStatus = 'starting' | 'ready' | 'failed';

interface LspState {
  servers: DetectedServer[];
  status: Record<string, ServerStatus>;
  progress: Record<string, string>;
}

export const useLanguageServers = create<LspState>(() => ({
  servers: [],
  status: {},
  progress: {},
}));

interface Session {
  id: string;
  languages: string[];
  client: LanguageClient | null;
  /** Documents the server knows about, by key. */
  open: Map<string, { version: number; listener: monaco.IDisposable }>;
  diagnostics: Map<string, Diagnostic[]>;
  unregister: () => void;
  stopping: boolean;
}

const sessions = new Map<string, Session>();
/** Restart attempts per server, so that one that keeps crashing is left alone. */
const crashes = new Map<string, number>();

const definitionFor = (languageId: string) =>
  useLanguageServers.getState().servers.find((s) => s.languages.includes(languageId));

export function serverForDocument(doc: Doc): DetectedServer | undefined {
  return doc.path ? definitionFor(lspLanguageId(doc.path, doc.model.getLanguageId())) : undefined;
}

/** Monaco's language id of a server language, e.g. TSX files are `typescript`. */
const monacoLanguage = (id: string) => id.replace(/react$/, '').replace('shellscript', 'shell');

function setStatus(id: string, status: ServerStatus | null) {
  useLanguageServers.setState((s) => {
    const next = { ...s.status };
    const progress = { ...s.progress };
    if (status) next[id] = status;
    else delete next[id];
    if (status !== 'ready') delete progress[id];
    return { status: next, progress };
  });
}

function publish(session: Session, uri: string) {
  const list = session.diagnostics.get(uri) ?? [];
  const parsed = monaco.Uri.parse(uri);
  const model = monaco.editor.getModel(parsed);
  const owner = `lsp:${session.id}`;
  const markers = list.map((d) => toMarker(d, session.id));
  if (model) {
    monaco.editor.setModelMarkers(model, owner, markers);
    setExternalProblems(owner, uri, []);
  } else {
    // Problems of files that are not open still belong in the Problems view.
    setExternalProblems(
      owner,
      uri,
      markers
        .filter((m) => m.severity > monaco.MarkerSeverity.Hint)
        .map((m) => ({
          uri,
          path: parsed.path,
          line: m.startLineNumber,
          column: m.startColumn,
          endColumn: m.endLineNumber === m.startLineNumber ? m.endColumn : m.startColumn,
          severity:
            m.severity === monaco.MarkerSeverity.Error
              ? 'error'
              : m.severity === monaco.MarkerSeverity.Warning
                ? 'warning'
                : 'info',
          message: m.message,
          source: m.source ?? session.id,
        })),
    );
  }
}

function openInSession(session: Session, doc: Doc) {
  const { client } = session;
  if (!client || !doc.path || session.open.has(doc.key)) return;
  const uri = doc.model.uri.toString();
  const language = lspLanguageId(doc.path, doc.model.getLanguageId());
  const entry = {
    version: 1,
    listener: doc.model.onDidChangeContent((event) => {
      // Changes are listed so that applying them one after the other is correct.
      client.didChange(
        uri,
        ++entry.version,
        event.changes.map((change) => ({ range: toRange(change.range), text: change.text })),
        () => doc.model.getValue(),
      );
    }),
  };
  session.open.set(doc.key, entry);
  client.didOpen(uri, language, entry.version, doc.model.getValue());
  publish(session, uri);
}

function closeInSession(session: Session, doc: Doc) {
  const entry = session.open.get(doc.key);
  if (!entry) return;
  entry.listener.dispose();
  session.open.delete(doc.key);
  const uri = doc.model.uri.toString();
  monaco.editor.setModelMarkers(doc.model, `lsp:${session.id}`, []);
  session.client?.didClose(uri);
}

function dispose(session: Session) {
  session.stopping = true;
  session.unregister();
  for (const entry of session.open.values()) entry.listener.dispose();
  session.open.clear();
  for (const uri of session.diagnostics.keys()) {
    session.diagnostics.set(uri, []);
    publish(session, uri);
  }
  sessions.delete(session.id);
  setStatus(session.id, null);
  if (session.id === 'typescript') setBuiltinTypeScript(true);
}

function enabled(): boolean {
  const { roots, trusted } = useWorkspace.getState();
  return trusted && roots.length > 0 && setting.boolean('lsp.enabled');
}

async function start(definition: DetectedServer): Promise<void> {
  const override = setting.string(`lsp.path.${definition.id}`);
  const command = override || definition.command;
  if (!command) return;
  const channel = definition.name;
  const session: Session = {
    id: definition.id,
    languages: definition.languages,
    client: null,
    open: new Map(),
    diagnostics: new Map(),
    unregister: () => {},
    stopping: false,
  };
  sessions.set(session.id, session);
  setStatus(session.id, 'starting');
  const { roots } = useWorkspace.getState();
  try {
    const transport = await startProcess(
      { command, args: definition.args, cwd: roots[0] },
      (line) => log(channel, line),
    );
    const client = new LanguageClient(transport, {
      folders: roots.map((root) => ({
        uri: monaco.Uri.file(root).toString(),
        name: basename(root),
      })),
      handlers: {
        diagnostics: (uri, list) => {
          if (session.stopping) return;
          const key = normalizeUri(uri);
          session.diagnostics.set(key, list);
          publish(session, key);
        },
        applyEdit: applyWorkspaceEdit,
        log: (text) => log(channel, text),
        message: (severity, text) => notify(`${channel}: ${text}`, severity),
        progress: (text) =>
          useLanguageServers.setState((s) => {
            const progress = { ...s.progress };
            if (text) progress[session.id] = text;
            else delete progress[session.id];
            return { progress };
          }),
      },
    });
    if (setting.boolean('advanced.logProtocol'))
      client.peer.trace = (direction, message) =>
        log(`${channel} protocol`, `${direction} ${message.slice(0, 2000)}`);
    transport.onClose((reason) => {
      client.peer.dispose(reason);
      if (session.stopping) return;
      log(channel, reason);
      dispose(session);
      const count = (crashes.get(definition.id) ?? 0) + 1;
      crashes.set(definition.id, count);
      if (count <= 2) setTimeout(() => void ensure(definition), 1500);
      else {
        setStatus(definition.id, 'failed');
        notify(`${channel} stopped repeatedly. See Output for details.`, 'error');
      }
    });
    await client.start();
    if (session.stopping) return void client.stop();
    session.client = client;
    session.unregister = registerProviders(
      {
        id: session.id,
        client,
        flush: () => {},
        diagnostics: (model) => session.diagnostics.get(model.uri.toString()) ?? [],
        serves: (model) => [...session.open.keys()].some((path) => uriPath(model.uri) === path),
      },
      [...new Set(definition.languages.map(monacoLanguage))],
    );
    // The server replaces the editor's built in analysis.
    if (session.id === 'typescript') setBuiltinTypeScript(false);
    setStatus(session.id, 'ready');
    log(channel, `started: ${command}`);
    for (const doc of allDocuments())
      if (serverForDocument(doc)?.id === session.id) openInSession(session, doc);
  } catch (error) {
    if (session.stopping) return;
    dispose(session);
    setStatus(definition.id, 'failed');
    log(channel, errorMessage(error));
    reportError(error, `Could not start ${channel}`);
  }
}

const hinted = new Set<string>();

async function ensure(definition: DetectedServer): Promise<void> {
  if (!enabled() || sessions.has(definition.id)) return;
  if (useLanguageServers.getState().status[definition.id] === 'failed') return;
  if (!definition.command && !setting.string(`lsp.path.${definition.id}`)) {
    if (!hinted.has(definition.id)) {
      hinted.add(definition.id);
      log(
        'Purrsmith',
        `${definition.name} is not installed. To enable it: ${definition.installHint}`,
      );
    }
    return;
  }
  await start(definition);
}

function documentAvailable(doc: Doc) {
  const definition = serverForDocument(doc);
  if (!definition) return;
  const session = sessions.get(definition.id);
  if (session) openInSession(session, doc);
  else void ensure(definition);
}

export async function stopLanguageServers(): Promise<void> {
  const running = [...sessions.values()];
  await Promise.all(
    running.map(async (session) => {
      dispose(session);
      await session.client?.stop();
    }),
  );
}

export async function restartLanguageServers(): Promise<void> {
  await stopLanguageServers();
  crashes.clear();
  useLanguageServers.setState({
    status: {},
    servers: await api.lspDetect(),
  });
  for (const doc of allDocuments()) documentAvailable(doc);
}

export async function initLanguageServers(): Promise<void> {
  useLanguageServers.setState({ servers: await api.lspDetect() });
  documentOpened.on(documentAvailable);
  documentClosed.on((doc) => {
    for (const session of sessions.values()) closeInSession(session, doc);
    // Keep its problems listed now that the model is going away.
    setTimeout(() => {
      for (const session of sessions.values()) publish(session, doc.model.uri.toString());
    }, 0);
  });
  documentSaved.on((doc) => {
    for (const session of sessions.values())
      if (session.open.has(doc.key))
        session.client?.didSave(doc.model.uri.toString(), () => doc.model.getValue());
  });
  filesChanged.on((paths) => {
    for (const session of sessions.values()) {
      if (!session.client?.wantsFileEvents) continue;
      void Promise.all(
        paths.map(async (path) => ({
          uri: monaco.Uri.file(path).toString(),
          type: ((await api.stamp(path)) ? 2 : 3) as 2 | 3,
        })),
      ).then((changes) => session.client?.filesChanged(changes));
    }
  });
  const reconsider = () => {
    for (const doc of allDocuments()) documentAvailable(doc);
  };
  trustChanged.on((trusted) => {
    if (trusted) reconsider();
    else void stopLanguageServers();
  });
  workspaceOpened.on(() => {
    void stopLanguageServers().then(() => {
      crashes.clear();
      reconsider();
    });
  });
  useSettings.subscribe((state, previous) => {
    const changed = Object.keys({ ...state.values, ...previous.values }).some(
      (key) => key.startsWith('lsp.') && state.values[key] !== previous.values[key],
    );
    if (changed) void restartLanguageServers().catch(reportError);
  });
  reconsider();
}

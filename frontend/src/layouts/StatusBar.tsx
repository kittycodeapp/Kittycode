import { CircleAlert, GitBranch, Palette, ShieldAlert, TriangleAlert } from 'lucide-react';
import * as monaco from 'monaco-editor';
import { useEffect, useState } from 'react';
import { executeCommand } from '../commands/registry';
import { useKeymap } from '../commands/service';
import { formatBinding } from '../commands/keys';
import { setDocumentLanguage, getDocument } from '../editor/documents';
import { activeEditor, cursorMoved, type CodeEditorInstance } from '../editor/instances';
import { LANGUAGE_NAMES, languageName } from '../editor/languages';
import { activeTab, useTabs } from '../editor/tabs';
import { useDebug } from '../debug/store';
import { useGit } from '../git/store';
import { serverForDocument, useLanguageServers } from '../lsp/manager';
import { showView } from '../state/layout';
import { showChannel } from '../state/output';
import { useProblemCount } from '../state/problems';
import { quickPick, reportError } from '../state/ui';
import { useWorkspace } from '../state/workspace';
import { findTheme, useThemes } from '../themes/registry';
import { useSetting } from '../settings/store';

interface Position {
  line: number;
  column: number;
  selected: number;
}

function useCursor(): Position | null {
  const [position, setPosition] = useState<Position | null>(null);
  useEffect(() => {
    const read = (editor: CodeEditorInstance) => {
      const selection = editor.getSelection();
      const model = editor.getModel();
      if (!selection || !model) return setPosition(null);
      setPosition({
        line: selection.positionLineNumber,
        column: selection.positionColumn,
        selected: model.getValueLengthInRange(selection),
      });
    };
    const unsubscribe = cursorMoved.on(read);
    // The editor may have been set up before this component subscribed.
    const editor = activeEditor();
    if (editor) read(editor);
    return unsubscribe;
  }, []);
  return position;
}

function DocumentItems({ docKey }: { docKey: string }) {
  const [, setVersion] = useState(0);
  const cursor = useCursor();
  const doc = getDocument(docKey);
  useEffect(() => {
    if (!doc) return;
    const refresh = () => setVersion((v) => v + 1);
    const options = doc.model.onDidChangeOptions(refresh);
    const language = doc.model.onDidChangeLanguage(refresh);
    return () => {
      options.dispose();
      language.dispose();
    };
  }, [doc]);
  if (!doc) return null;
  const { insertSpaces, tabSize } = doc.model.getOptions();
  const eol = doc.model.getEOL() === '\r\n' ? 'CRLF' : 'LF';

  const pickIndentation = async () => {
    const id = await quickPick(
      'Indentation',
      [true, false].flatMap((spaces) =>
        [2, 4, 8].map((size) => ({
          id: `${spaces}:${size}`,
          label: `${spaces ? 'Spaces' : 'Tabs'}: ${size}`,
        })),
      ),
      { selected: `${insertSpaces}:${tabSize}` },
    );
    if (!id) return;
    const [spaces, size] = id.split(':');
    doc.model.updateOptions({
      insertSpaces: spaces === 'true',
      tabSize: Number(size),
      indentSize: Number(size),
    });
  };
  const pickEol = async () => {
    const id = await quickPick(
      'End of line',
      [
        { id: 'LF', label: 'LF' },
        { id: 'CRLF', label: 'CRLF' },
      ],
      {
        selected: eol,
      },
    );
    if (id)
      doc.model.pushEOL(
        id === 'CRLF' ? monaco.editor.EndOfLineSequence.CRLF : monaco.editor.EndOfLineSequence.LF,
      );
  };
  const pickLanguage = async () => {
    const id = await quickPick(
      'Language mode',
      Object.entries(LANGUAGE_NAMES).map(([key, label]) => ({ id: key, label })),
      { selected: doc.model.getLanguageId() },
    );
    if (id) await setDocumentLanguage(doc, id);
  };

  return (
    <>
      {cursor && (
        <button onClick={() => void executeCommand('editor.action.gotoLine')}>
          Ln {cursor.line}, Col {cursor.column}
          {cursor.selected > 0 && ` (${cursor.selected} selected)`}
        </button>
      )}
      <button onClick={() => void pickIndentation().catch(reportError)}>
        {insertSpaces ? 'Spaces' : 'Tabs'}: {tabSize}
      </button>
      <span>{doc.bom ? 'UTF-8 with BOM' : 'UTF-8'}</span>
      <button onClick={() => void pickEol().catch(reportError)}>{eol}</button>
      <button onClick={() => void pickLanguage().catch(reportError)}>
        {languageName(doc.path, doc.model.getLanguageId())}
      </button>
    </>
  );
}

/** Whether the active file has a language server, and what that server is doing. */
function ServerItem({ docKey }: { docKey: string }) {
  const { status, progress, servers } = useLanguageServers();
  const doc = getDocument(docKey);
  const server = doc && servers.length ? serverForDocument(doc) : undefined;
  if (!server) return null;
  const state = status[server.id];
  if (!state && server.command) return null;
  const label = !state
    ? `${server.name}: not installed`
    : state === 'ready'
      ? (progress[server.id] ?? server.name)
      : `${server.name}: ${state}…`;
  return (
    <button
      className="server-status"
      data-status={state ?? 'missing'}
      title={state ? 'Show the server log' : server.installHint}
      onClick={() => {
        showChannel(state ? server.name : 'Purrsmith');
        showView('output');
      }}
    >
      <span className="ellipsis">{label}</span>
    </button>
  );
}

export function StatusBar() {
  const docKey = useTabs((s) => activeTab(s)?.docKey);
  const branch = useGit((s) => (s.status ? (s.status.branch ?? s.status.head) : null));
  const ahead = useGit((s) => s.status?.ahead ?? 0);
  const behind = useGit((s) => s.status?.behind ?? 0);
  const busy = useGit((s) => s.busy);
  const { errors, warnings } = useProblemCount();
  const roots = useWorkspace((s) => s.roots);
  const trusted = useWorkspace((s) => s.trusted);
  const themeId = useSetting<string>('workbench.colorTheme');
  const theme = useThemes((s) => findTheme(themeId, s.themes).name);
  const debugging = useDebug((s) => s.status !== 'inactive');
  const pending = useKeymap((s) => s.pending && formatBinding(s.pending, s.platform));
  return (
    <footer className={debugging ? 'status-bar debugging' : 'status-bar'}>
      {roots.length > 0 && !trusted && (
        <button
          className="emphasis"
          onClick={() => void executeCommand('purrsmith.trustWorkspace')}
        >
          <ShieldAlert size={13} /> Restricted
        </button>
      )}
      {branch && (
        <button onClick={() => void executeCommand('git.checkout')} title="Switch branch">
          <GitBranch size={13} /> {branch}
          {(ahead > 0 || behind > 0) && ` ↓${behind} ↑${ahead}`}
        </button>
      )}
      <button onClick={() => showView('problems')} title="Problems">
        <CircleAlert size={13} /> {errors}
        <TriangleAlert size={13} /> {warnings}
      </button>
      {pending && <span>({pending}) was pressed. Waiting for the second key…</span>}
      {busy && <span>{busy}</span>}
      <div className="spacer" />
      {docKey && <ServerItem docKey={docKey} />}
      {docKey && <DocumentItems key={docKey} docKey={docKey} />}
      <button
        onClick={() => void executeCommand('workbench.action.selectTheme')}
        title="Color theme"
      >
        <Palette size={13} /> {theme}
      </button>
    </footer>
  );
}

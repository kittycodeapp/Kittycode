/** Change markers in the gutter, inline blame and conflict actions in the editor. */
import * as monaco from 'monaco-editor';
import { findDocument } from '../editor/documents';
import { addEditorFeature, type CodeEditorInstance } from '../editor/instances';
import { api, type BlameLine } from '../ipc';
import { setting, useSettings } from '../settings/store';
import { findConflicts, resolveConflictLines, type Side } from './conflicts';
import { diffLines } from './diff';
import { useGit } from './store';

/** Path of a file relative to the repository, or null when it is outside. */
export function repositoryPath(path: string): string | null {
  const { top } = useGit.getState();
  return top && path.startsWith(`${top}/`) ? path.slice(top.length + 1) : null;
}

const RULER = { added: '#3fb27f', modified: '#d9a441', deleted: '#e0566f' };

function attachGutter(editor: CodeEditorInstance): () => void {
  const decorations = editor.createDecorationsCollection();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let base: { key: string; text: string | null } | null = null;
  let disposed = false;

  const render = () => {
    const model = editor.getModel();
    if (!model || base?.text == null) return decorations.clear();
    decorations.set(
      diffLines(base.text, model.getValue()).map((hunk) => ({
        range: new monaco.Range(hunk.start, 1, hunk.end, 1),
        options: {
          isWholeLine: true,
          linesDecorationsClassName: `gutter-change ${hunk.type}`,
          overviewRuler: {
            color: RULER[hunk.type],
            position: monaco.editor.OverviewRulerLane.Left,
          },
        },
      })),
    );
  };

  // The base of the comparison is the staged version, so staging a change clears its marker.
  const reload = async () => {
    const model = editor.getModel();
    const doc = model ? findDocument(model) : undefined;
    const relative = doc?.path ? repositoryPath(doc.path) : null;
    const { root, status, revision } = useGit.getState();
    const untracked = status?.entries.some((e) => e.untracked && e.path === relative);
    if (!setting.boolean('git.gutter') || !root || !relative || untracked || disposed) {
      base = null;
      return decorations.clear();
    }
    const key = `${relative}@${revision}`;
    if (base?.key !== key) {
      const text = await api.git.show(root, '', relative).catch(() => null);
      base = { key, text };
    }
    if (!disposed && editor.getModel() === model) render();
  };

  const later = (delay: number, run: () => void) => {
    clearTimeout(timer);
    timer = setTimeout(run, delay);
  };
  const listeners = [
    editor.onDidChangeModel(() => void reload()),
    editor.onDidChangeModelContent(() => later(250, render)),
  ];
  const unsubscribe = useGit.subscribe((state, previous) => {
    if (state.revision !== previous.revision || state.top !== previous.top) void reload();
  });
  const unsettings = useSettings.subscribe(() => void reload());
  void reload();
  return () => {
    disposed = true;
    clearTimeout(timer);
    for (const listener of listeners) listener.dispose();
    unsubscribe();
    unsettings();
  };
}

const ago = (time: number) => {
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31536000],
    ['month', 2592000],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ];
  const seconds = Date.now() / 1000 - time;
  const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const [unit, size] of units)
    if (seconds >= size) return format.format(-Math.floor(seconds / size), unit);
  return 'just now';
};

function attachBlame(editor: CodeEditorInstance): () => void {
  const decorations = editor.createDecorationsCollection();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cache: { key: string; lines: BlameLine[] } | null = null;
  let disposed = false;

  const update = async () => {
    decorations.clear();
    const model = editor.getModel();
    const doc = model ? findDocument(model) : undefined;
    const relative = doc?.path ? repositoryPath(doc.path) : null;
    const position = editor.getPosition();
    const { root, revision } = useGit.getState();
    if (!setting.boolean('git.blame') || !model || !relative || !root || !position) return;
    const key = `${relative}@${revision}@${doc!.stamp}`;
    if (cache?.key !== key)
      cache = { key, lines: await api.git.blame(root, relative).catch(() => []) };
    // Blame describes the file on disk; unsaved edits would shift its line numbers.
    if (disposed || editor.getModel() !== model) return;
    if (model.getAlternativeVersionId() !== doc!.savedVersion) return;
    const line = cache.lines.find((b) => b.line === position.lineNumber);
    if (!line) return;
    const column = model.getLineMaxColumn(line.line);
    decorations.set([
      {
        range: new monaco.Range(line.line, column, line.line, column),
        options: {
          after: {
            content: line.uncommitted
              ? '    You • not committed yet'
              : `    ${line.author}, ${ago(line.time)} • ${line.summary}`,
            inlineClassName: 'blame-annotation',
          },
          showIfCollapsed: true,
        },
      },
    ]);
  };

  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void update(), 200);
  };
  const listeners = [
    editor.onDidChangeCursorPosition(later),
    editor.onDidChangeModel(later),
    editor.onDidChangeModelContent(later),
  ];
  const unsettings = useSettings.subscribe(later);
  later();
  return () => {
    disposed = true;
    clearTimeout(timer);
    for (const listener of listeners) listener.dispose();
    unsettings();
  };
}

function registerConflictActions(): void {
  const resolve = 'purrsmith.resolveConflictBlock';
  monaco.editor.registerCommand(
    resolve,
    (_accessor, model: monaco.editor.ITextModel, start: number, side: Side) => {
      const lines = model.getLinesContent();
      const conflict = findConflicts(lines).find((c) => c.start === start);
      if (!conflict) return;
      const replacement = resolveConflictLines(lines, conflict, side);
      const last = conflict.end === lines.length;
      const range = last
        ? new monaco.Range(start, 1, conflict.end, model.getLineMaxColumn(conflict.end))
        : new monaco.Range(start, 1, conflict.end + 1, 1);
      const text = replacement.join('\n') + (last || !replacement.length ? '' : '\n');
      model.pushStackElement();
      model.pushEditOperations([], [{ range, text }], () => null);
      model.pushStackElement();
    },
  );
  monaco.languages.registerCodeLensProvider('*', {
    provideCodeLenses(model) {
      const conflicts = findConflicts(model.getLinesContent());
      return {
        lenses: conflicts.flatMap((conflict) =>
          (
            [
              ['current', 'Accept Current Change'],
              ['incoming', 'Accept Incoming Change'],
              ['both', 'Accept Both Changes'],
            ] as const
          ).map(([side, title]) => ({
            range: new monaco.Range(conflict.start, 1, conflict.start, 1),
            command: { id: resolve, title, arguments: [model, conflict.start, side] },
          })),
        ),
        dispose() {},
      };
    },
  });
}

export function initGitEditor(): void {
  registerConflictActions();
  addEditorFeature(attachGutter);
  addEditorFeature(attachBlame);
}

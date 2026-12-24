/** Breakpoints in the gutter, the current line and values on hover. */
import * as monaco from 'monaco-editor';
import { documentOpened, findDocument } from '../editor/documents';
import { activeEditor, addEditorFeature, type CodeEditorInstance } from '../editor/instances';
import { reportError, prompt, showMenu } from '../state/ui';
import {
  breakpointAt,
  currentFrameLocation,
  hoverValue,
  setBreakpoints,
  toggleBreakpoint,
  updateBreakpoint,
  useDebug,
  type Breakpoint,
} from './store';

const { GUTTER_GLYPH_MARGIN } = monaco.editor.MouseTargetType;

function glyph(b: Breakpoint, debugging: boolean): string {
  const kind = b.logMessage ? 'log' : b.condition || b.hitCondition ? 'condition' : 'plain';
  const state = !b.enabled ? ' disabled' : debugging && !b.state?.verified ? ' unverified' : '';
  return `breakpoint ${kind}${state}`;
}

function hoverText(b: Breakpoint): string {
  return [
    b.logMessage ? `Logpoint: ${b.logMessage}` : 'Breakpoint',
    b.condition && `Condition: ${b.condition}`,
    b.hitCondition && `Hit count: ${b.hitCondition}`,
    b.state?.message,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * Keeps one model's breakpoint markers. The markers move with the text as it is edited, and
 * the breakpoints follow them.
 */
function trackModel(model: monaco.editor.ITextModel, path: string): () => void {
  let markers = new Map<string, number>();
  let drawing = false;

  const draw = () => {
    if (model.isDisposed()) return;
    const { breakpoints, status } = useDebug.getState();
    const own = breakpoints.filter((b) => b.path === path && b.line <= model.getLineCount());
    drawing = true;
    const ids = model.deltaDecorations(
      [...markers.keys()],
      own.map((b) => ({
        range: new monaco.Range(b.line, 1, b.line, 1),
        options: {
          glyphMarginClassName: glyph(b, status !== 'inactive'),
          glyphMarginHoverMessage: { value: hoverText(b) },
          stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
        },
      })),
    );
    drawing = false;
    markers = new Map(ids.map((id, i) => [id, own[i]!.line]));
  };

  const follow = () => {
    if (drawing || !markers.size) return;
    const moved = new Map<number, number>();
    for (const [id, line] of markers) {
      const now = model.getDecorationRange(id)?.startLineNumber;
      if (now !== undefined && now !== line) moved.set(line, now);
    }
    if (!moved.size) return;
    const list = new Map<number, Breakpoint>();
    for (const b of useDebug.getState().breakpoints.filter((b) => b.path === path)) {
      const line = moved.get(b.line) ?? b.line;
      list.set(line, { ...b, line });
    }
    setBreakpoints(path, [...list.values()]);
  };

  const content = model.onDidChangeContent(follow);
  const unsubscribe = useDebug.subscribe((state, previous) => {
    if (state.breakpoints !== previous.breakpoints || state.status !== previous.status) draw();
  });
  draw();
  return () => {
    content.dispose();
    unsubscribe();
  };
}

async function edit(
  path: string,
  line: number,
  field: 'condition' | 'logMessage' | 'hitCondition',
) {
  const labels = {
    condition: ['Breakpoint condition', 'Stop when this expression is true, e.g. i > 3'],
    hitCondition: ['Hit count', 'Stop after this many hits, e.g. 5'],
    logMessage: ['Log message', 'Printed without stopping; {expression} is replaced'],
  } as const;
  const [title, placeholder] = labels[field];
  const value = await prompt(title, { value: breakpointAt(path, line)?.[field], placeholder });
  if (value !== null) updateBreakpoint(path, line, { [field]: value || undefined });
}

function breakpointMenu(event: { clientX: number; clientY: number }, path: string, line: number) {
  const existing = breakpointAt(path, line);
  const run = (field: Parameters<typeof edit>[2]) => () =>
    void edit(path, line, field).catch(reportError);
  showMenu(event, [
    existing
      ? { label: 'Remove Breakpoint', run: () => updateBreakpoint(path, line, null) }
      : { label: 'Add Breakpoint', run: () => updateBreakpoint(path, line, {}) },
    {
      label: existing?.condition ? 'Edit Condition…' : 'Add Conditional Breakpoint…',
      run: run('condition'),
    },
    { label: existing?.logMessage ? 'Edit Log Message…' : 'Add Logpoint…', run: run('logMessage') },
    { label: 'Hit Count…', run: run('hitCondition') },
    {
      label: existing?.enabled === false ? 'Enable' : 'Disable',
      disabled: !existing,
      run: () => updateBreakpoint(path, line, { enabled: existing?.enabled === false }),
    },
  ]);
}

const filePath = (editor: CodeEditorInstance) => {
  const model = editor.getModel();
  return model ? (findDocument(model)?.path ?? null) : null;
};

function attach(editor: CodeEditorInstance): () => void {
  const current = editor.createDecorationsCollection();
  const showCurrent = () => {
    const location = currentFrameLocation();
    if (!location || editor.getModel()?.uri.toString() !== location.uri) return current.clear();
    current.set([
      {
        range: new monaco.Range(location.line, 1, location.line, 1),
        options: {
          isWholeLine: true,
          className: location.top ? 'debug-line' : 'debug-line caller',
          glyphMarginClassName: location.top ? 'debug-arrow' : 'debug-arrow caller',
        },
      },
    ]);
  };

  const listeners = [
    editor.onDidChangeModel(showCurrent),
    editor.onMouseDown((e) => {
      const path = filePath(editor);
      const line = e.target.position?.lineNumber;
      if (e.target.type !== GUTTER_GLYPH_MARGIN || !path || !line) return;
      if (e.event.leftButton) toggleBreakpoint(path, line);
    }),
    editor.onContextMenu((e) => {
      const path = filePath(editor);
      const line = e.target.position?.lineNumber;
      if (e.target.type !== GUTTER_GLYPH_MARGIN || !path || !line) return;
      e.event.preventDefault();
      e.event.stopPropagation();
      breakpointMenu({ clientX: e.event.posx, clientY: e.event.posy }, path, line);
    }),
  ];
  const unsubscribe = useDebug.subscribe((state, previous) => {
    if (state.frameId !== previous.frameId || state.frames !== previous.frames) showCurrent();
  });
  showCurrent();
  return () => {
    for (const listener of listeners) listener.dispose();
    unsubscribe();
  };
}

export function toggleBreakpointAtCursor(): void {
  const editor = activeEditor();
  const path = editor && filePath(editor);
  const line = editor?.getPosition()?.lineNumber;
  if (path && line) toggleBreakpoint(path, line);
}

/** `a.b[0].c` around the hovered column. */
export function expressionAt(line: string, column: number): { text: string; start: number } | null {
  const pattern = /[A-Za-z_$][\w$]*(?:(?:\.|->|::)[A-Za-z_$][\w$]*|\[[\w"' ]*\])*/g;
  for (const match of line.matchAll(pattern)) {
    const start = match.index;
    const end = start + match[0].length;
    if (column - 1 < start || column - 1 >= end) continue;
    // Only the part up to the word under the pointer: hovering `a` in `a.b` means `a`.
    const rest = /^[\w$]*\]?/.exec(line.slice(column - 1))![0];
    return { text: line.slice(start, column - 1 + rest.length), start: start + 1 };
  }
  return null;
}

export function initDebugEditor(): void {
  const stops = new Map<monaco.editor.ITextModel, () => void>();
  documentOpened.on((doc) => {
    if (!doc.path || stops.has(doc.model)) return;
    const model = doc.model;
    stops.set(model, trackModel(model, doc.path));
    model.onWillDispose(() => {
      stops.get(model)?.();
      stops.delete(model);
    });
  });
  addEditorFeature(attach);
  monaco.languages.registerHoverProvider('*', {
    async provideHover(model, position) {
      if (useDebug.getState().status !== 'stopped' || !findDocument(model)) return null;
      const found = expressionAt(model.getLineContent(position.lineNumber), position.column);
      if (!found) return null;
      const value = await hoverValue(found.text);
      if (!value) return null;
      return {
        range: new monaco.Range(
          position.lineNumber,
          found.start,
          position.lineNumber,
          found.start + found.text.length,
        ),
        contents: [{ value: `\`\`\`\n${found.text} = ${value.value}\n\`\`\`` }],
      };
    },
  });
}

/** State of the workspace wide search. It lives outside the view so results survive. */
import { create } from 'zustand';
import { allDocuments, isDirty } from '../editor/documents';
import { activeEditor } from '../editor/instances';
import { api, type FileMatches, type SearchOptions, type SearchSummary } from '../ipc';
import { errorMessage } from '../lib/errors';
import { setting } from '../settings/store';
import { showView } from '../state/layout';
import { confirm, notify, reportError } from '../state/ui';
import { workspaceOpened } from '../state/workspace';

interface SearchState {
  query: string;
  replacement: string;
  replacing: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
  include: string;
  exclude: string;
  results: FileMatches[];
  collapsed: Record<string, boolean>;
  summary: SearchSummary | null;
  running: boolean;
  error: string | null;
  /** Increases to ask the view to focus the query field. */
  focus: number;
}

export const useSearch = create<SearchState>(() => ({
  query: '',
  replacement: '',
  replacing: false,
  caseSensitive: false,
  wholeWord: false,
  regex: false,
  include: '',
  exclude: '',
  results: [],
  collapsed: {},
  summary: null,
  running: false,
  error: null,
  focus: 0,
}));

const globs = (text: string) =>
  text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

export function searchOptions(): SearchOptions {
  const s = useSearch.getState();
  return {
    caseSensitive: s.caseSensitive,
    wholeWord: s.wholeWord,
    regex: s.regex,
    include: globs(s.include),
    exclude: [...globs(s.exclude), ...setting.list('search.exclude')],
    maxResults: setting.number('search.maxResults'),
  };
}

let current = 0;

export async function runSearch(): Promise<void> {
  const id = ++current;
  const { query } = useSearch.getState();
  if (!query) {
    void api.searchCancel(id - 1);
    useSearch.setState({ results: [], summary: null, running: false, error: null });
    return;
  }
  useSearch.setState({ results: [], summary: null, running: true, error: null, collapsed: {} });
  // Results arrive file by file; rendering once per frame keeps the UI fluid.
  const buffer: FileMatches[] = [];
  let frame = 0;
  const flush = () => {
    frame = 0;
    if (id !== current) return;
    const batch = buffer.splice(0);
    if (batch.length) useSearch.setState((s) => ({ results: s.results.concat(batch) }));
  };
  try {
    const summary = await api.searchText(id, query, searchOptions(), (file) => {
      buffer.push(file);
      frame ||= requestAnimationFrame(flush);
    });
    // The summary can arrive before the last channel messages have been delivered.
    await new Promise((resolve) => setTimeout(resolve, 30));
    flush();
    if (id === current) useSearch.setState({ summary, running: false });
  } catch (error) {
    if (id === current)
      useSearch.setState({ running: false, error: errorMessage(error), results: [] });
  }
}

export async function replaceInFiles(paths: string[]): Promise<void> {
  const { query, replacement } = useSearch.getState();
  if (!query || !paths.length) return;
  const unsaved = allDocuments().filter((d) => d.path && paths.includes(d.path) && isDirty(d.key));
  if (unsaved.length) {
    notify('Save your open files before replacing in them.', 'warning');
    return;
  }
  const what = paths.length === 1 ? 'one file' : `${paths.length} files`;
  if (
    !(await confirm(
      `Replace in ${what}?`,
      `Every match of “${query}” becomes “${replacement}”. Local file history does not cover this.`,
      'Replace',
    ))
  )
    return;
  try {
    const done = await api.searchReplace(paths, query, searchOptions(), replacement);
    notify(`Replaced ${done.replacements} matches in ${done.files} files.`, 'success');
    await runSearch();
  } catch (error) {
    reportError(error, 'Replace failed');
  }
}

/** Opens the search view, taking over the editor's selection as the query. */
export function focusSearch(replace = false): void {
  const editor = activeEditor();
  const selection = editor?.getSelection();
  const text = selection && editor?.getModel()?.getValueInRange(selection);
  if (text && !text.includes('\n')) useSearch.setState({ query: text });
  useSearch.setState((s) => ({ focus: s.focus + 1, replacing: replace || s.replacing }));
  showView('search');
  if (text) void runSearch();
}

export function initSearch(): void {
  workspaceOpened.on(() => {
    current++;
    useSearch.setState({ results: [], summary: null, running: false, error: null });
  });
}

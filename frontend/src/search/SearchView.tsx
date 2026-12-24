import { CaseSensitive, ChevronRight, Regex, Replace, ReplaceAll, WholeWord } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FileIcon } from '../components/FileIcon';
import { IconButton } from '../components/IconButton';
import { VirtualList } from '../components/VirtualList';
import { openFile } from '../editor/actions';
import type { FileMatches, SearchMatch } from '../ipc';
import { basename, dirname, relativeTo } from '../lib/paths';
import { useWorkspace } from '../state/workspace';
import { replaceInFiles, runSearch, useSearch } from './store';

type Row = { file: FileMatches } | { path: string; match: SearchMatch };

function Query() {
  const state = useSearch();
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [details, setDetails] = useState(!!(state.include || state.exclude));

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [state.focus]);

  const change = (patch: Partial<typeof state>, delay = 200) => {
    useSearch.setState(patch);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void runSearch(), delay);
  };
  const onKeyDown = (e: React.KeyboardEvent) => e.key === 'Enter' && change({}, 0);
  const toggle = (key: 'caseSensitive' | 'wholeWord' | 'regex') =>
    change({ [key]: !state[key] }, 0);

  return (
    <div className="search-query">
      <div className="search-line">
        <IconButton
          icon={ChevronRight}
          label="Toggle replace"
          className={state.replacing ? 'turned' : ''}
          onClick={() => useSearch.setState({ replacing: !state.replacing })}
        />
        <input
          ref={input}
          className="field"
          name="search"
          placeholder="Search"
          value={state.query}
          spellCheck={false}
          onChange={(e) => change({ query: e.target.value })}
          onKeyDown={onKeyDown}
        />
      </div>
      {state.replacing && (
        <div className="search-line indented">
          <input
            className="field"
            name="replace"
            placeholder="Replace"
            value={state.replacement}
            spellCheck={false}
            onChange={(e) => useSearch.setState({ replacement: e.target.value })}
          />
          <IconButton
            icon={ReplaceAll}
            label="Replace all"
            disabled={!state.results.length || state.running}
            onClick={() => void replaceInFiles(state.results.map((f) => f.path))}
          />
        </div>
      )}
      <div className="search-options">
        <IconButton
          icon={CaseSensitive}
          label="Match case"
          active={state.caseSensitive}
          onClick={() => toggle('caseSensitive')}
        />
        <IconButton
          icon={WholeWord}
          label="Match whole word"
          active={state.wholeWord}
          onClick={() => toggle('wholeWord')}
        />
        <IconButton
          icon={Regex}
          label="Use regular expression"
          active={state.regex}
          onClick={() => toggle('regex')}
        />
        <span className="spacer" />
        <button
          className="text-button"
          aria-expanded={details}
          onClick={() => setDetails(!details)}
        >
          Files…
        </button>
      </div>
      {details && (
        <>
          <input
            className="field"
            placeholder="Include, e.g. src/**, *.rs"
            value={state.include}
            spellCheck={false}
            onChange={(e) => change({ include: e.target.value }, 400)}
          />
          <input
            className="field"
            placeholder="Exclude"
            value={state.exclude}
            spellCheck={false}
            onChange={(e) => change({ exclude: e.target.value }, 400)}
          />
        </>
      )}
    </div>
  );
}

function Status() {
  const { running, error, summary, query } = useSearch();
  if (error) return <p className="search-status error selectable">{error}</p>;
  if (running) return <p className="search-status muted">Searching…</p>;
  if (!summary || !query) return null;
  return (
    <p className="search-status muted">
      {summary.matches
        ? `${summary.matches} results in ${summary.files} files`
        : 'No results found'}
      {summary.truncated && ' (limit reached, refine your search)'}
      {summary.skipped > 0 && `; ${summary.skipped} files could not be read`}
    </p>
  );
}

export function SearchView() {
  const results = useSearch((s) => s.results);
  const collapsed = useSearch((s) => s.collapsed);
  const replacing = useSearch((s) => s.replacing);
  const roots = useWorkspace((s) => s.roots);
  const rows = useMemo(
    () =>
      results.flatMap((file): Row[] => [
        { file },
        ...(collapsed[file.path] ? [] : file.matches.map((match) => ({ path: file.path, match }))),
      ]),
    [results, collapsed],
  );
  if (!roots.length) return <p className="empty">Open a folder to search in it.</p>;

  return (
    <div className="search-view">
      <Query />
      <Status />
      <VirtualList
        count={rows.length}
        rowHeight={24}
        label="Search results"
        row={(index) => {
          const row = rows[index]!;
          if ('file' in row) {
            const { path, matches } = row.file;
            const directory = dirname(relativeTo(path, roots));
            return (
              <div key={path} className="search-file">
                <button
                  className="list-row header"
                  aria-expanded={!collapsed[path]}
                  onClick={() =>
                    useSearch.setState((s) => ({
                      collapsed: { ...s.collapsed, [path]: !s.collapsed[path] },
                    }))
                  }
                >
                  <ChevronRight size={13} className={collapsed[path] ? '' : 'turned'} />
                  <FileIcon path={path} />
                  <span>{basename(path)}</span>
                  <span className="muted ellipsis">{directory === '/' ? '' : directory}</span>
                  <span className="badge">{matches.length}</span>
                </button>
                {replacing && (
                  <IconButton
                    icon={Replace}
                    label="Replace in this file"
                    onClick={() => void replaceInFiles([path])}
                  />
                )}
              </div>
            );
          }
          const { match, path } = row;
          const before = match.preview.slice(0, match.previewStart).trimStart();
          return (
            <button
              key={`${path}:${match.line}:${match.column}`}
              className="list-row indented match"
              title={`${relativeTo(path, roots)}:${match.line}`}
              onClick={() =>
                void openFile(path, {
                  preview: true,
                  line: match.line,
                  column: match.column,
                  endColumn: match.endColumn,
                })
              }
            >
              <span className="ellipsis">
                {before}
                <mark>{match.preview.slice(match.previewStart, match.previewEnd)}</mark>
                {match.preview.slice(match.previewEnd)}
              </span>
            </button>
          );
        }}
      />
    </div>
  );
}

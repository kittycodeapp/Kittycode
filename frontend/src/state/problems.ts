/** Diagnostics of all documents, mirrored from Monaco's markers. */
import * as monaco from 'monaco-editor';
import { create } from 'zustand';
import { uriPath } from '../lib/paths';

export interface Problem {
  uri: string;
  path: string;
  line: number;
  column: number;
  endColumn: number;
  severity: 'error' | 'warning' | 'info' | 'hint';
  message: string;
  source: string;
}

export const useProblems = create<{ problems: Problem[] }>(() => ({ problems: [] }));

const SEVERITY: Record<number, Problem['severity']> = {
  [monaco.MarkerSeverity.Error]: 'error',
  [monaco.MarkerSeverity.Warning]: 'warning',
  [monaco.MarkerSeverity.Info]: 'info',
  [monaco.MarkerSeverity.Hint]: 'hint',
};

/** Problems reported for files without a model, by source and file. */
const external = new Map<string, Problem[]>();
let scheduled = false;

function refresh(): void {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    const open = monaco.editor
      .getModelMarkers({})
      .filter((m) => m.resource.scheme === 'file' && m.severity > monaco.MarkerSeverity.Hint)
      .map((m) => ({
        uri: m.resource.toString(),
        path: uriPath(m.resource),
        line: m.startLineNumber,
        column: m.startColumn,
        endColumn: m.endLineNumber === m.startLineNumber ? m.endColumn : m.startColumn,
        severity: SEVERITY[m.severity]!,
        message: m.message,
        source: m.source ?? m.owner,
      }));
    const problems = [...open, ...[...external.values()].flat()].sort(
      (a, b) =>
        a.path.localeCompare(b.path) || a.severity.localeCompare(b.severity) || a.line - b.line,
    );
    useProblems.setState({ problems });
  });
}

export function setExternalProblems(source: string, uri: string, problems: Problem[]): void {
  const key = `${source}\0${uri}`;
  if (problems.length) external.set(key, problems);
  else if (!external.delete(key)) return;
  refresh();
}

export function watchMarkers(): void {
  monaco.editor.onDidChangeMarkers(refresh);
}

const count = (problems: Problem[], severity: Problem['severity']) =>
  problems.filter((p) => p.severity === severity).length;

/** The errors as the status bar counts them. */
export const errorCount = () => count(useProblems.getState().problems, 'error');

export function useProblemCount() {
  const errors = useProblems((s) => count(s.problems, 'error'));
  const warnings = useProblems((s) => count(s.problems, 'warning'));
  return { errors, warnings };
}

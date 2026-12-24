/** Diagnostics of all documents, mirrored from Monaco's markers. */
import * as monaco from 'monaco-editor';
import { create } from 'zustand';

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

export function watchMarkers(): void {
  let scheduled = false;
  monaco.editor.onDidChangeMarkers(() => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      const problems = monaco.editor
        .getModelMarkers({})
        .filter((m) => m.resource.scheme === 'file' && m.severity > monaco.MarkerSeverity.Hint)
        .map((m) => ({
          uri: m.resource.toString(),
          path: m.resource.path,
          line: m.startLineNumber,
          column: m.startColumn,
          endColumn: m.endLineNumber === m.startLineNumber ? m.endColumn : m.startColumn,
          severity: SEVERITY[m.severity]!,
          message: m.message,
          source: m.source ?? m.owner,
        }))
        .sort((a, b) => a.path.localeCompare(b.path) || b.severity.localeCompare(a.severity) || a.line - b.line);
      useProblems.setState({ problems });
    });
  });
}

export function useProblemCount() {
  const errors = useProblems((s) => s.problems.filter((p) => p.severity === 'error').length);
  const warnings = useProblems((s) => s.problems.filter((p) => p.severity === 'warning').length);
  return { errors, warnings };
}

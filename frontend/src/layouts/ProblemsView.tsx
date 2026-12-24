import { CircleAlert, Info, TriangleAlert } from 'lucide-react';
import { FileIcon } from '../components/FileIcon';
import { VirtualList } from '../components/VirtualList';
import { openFile } from '../editor/actions';
import { relativeTo } from '../lib/paths';
import { useProblems, type Problem } from '../state/problems';
import { useWorkspace } from '../state/workspace';

const ICONS = { error: CircleAlert, warning: TriangleAlert, info: Info, hint: Info };

export function ProblemsView() {
  const problems = useProblems((state) => state.problems);
  const roots = useWorkspace((state) => state.roots);
  if (!problems.length)
    return <p className="empty">No problems have been reported for open files.</p>;

  const rows: ({ file: string } | Problem)[] = [];
  let previous = '';
  for (const problem of problems) {
    if (problem.path !== previous) rows.push({ file: (previous = problem.path) });
    rows.push(problem);
  }
  return (
    <VirtualList
      count={rows.length}
      rowHeight={24}
      label="Problems"
      row={(index) => {
        const row = rows[index]!;
        if ('file' in row)
          return (
            <div key={index} className="list-row header">
              <FileIcon path={row.file} />
              <span>{relativeTo(row.file, roots)}</span>
            </div>
          );
        const Icon = ICONS[row.severity];
        return (
          <button
            key={index}
            className="list-row indented"
            title={row.message}
            onClick={() =>
              void openFile(row.path, {
                line: row.line,
                column: row.column,
                endColumn: row.endColumn,
              })
            }
          >
            <Icon size={14} className={row.severity} />
            <span className="ellipsis">{row.message.split('\n')[0]}</span>
            <span className="muted">
              {row.source} [Ln {row.line}, Col {row.column}]
            </span>
          </button>
        );
      }}
    />
  );
}

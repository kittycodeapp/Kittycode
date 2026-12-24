/** A value and, on demand, its members. */
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useEffect } from 'react';
import type { Variable } from '../dap/types';
import { reportError } from '../state/ui';
import { loadChildren, setExpanded, useDebug } from './store';

export function VariableRow({
  variable,
  path,
  depth,
}: {
  variable: Variable;
  path: string;
  depth: number;
}) {
  const reference = variable.variablesReference;
  const open = useDebug((s) => s.expanded[path] ?? false);
  const children = useDebug((s) => s.children[reference]);
  const stopped = useDebug((s) => s.status === 'stopped');

  useEffect(() => {
    if (open && reference && !children && stopped) loadChildren(reference).catch(reportError);
  }, [open, reference, children, stopped]);

  return (
    <>
      <button
        className="variable-row"
        style={{ paddingLeft: 8 + depth * 12 }}
        onClick={() => reference && setExpanded(path, !open)}
        aria-expanded={reference ? open : undefined}
        title={`${variable.name}${variable.type ? `: ${variable.type}` : ''}\n${variable.value}`}
      >
        <span className="twisty">
          {reference ? open ? <ChevronDown size={14} /> : <ChevronRight size={14} /> : null}
        </span>
        <span className={variable.value ? 'variable-name assigned' : 'variable-name'}>
          {variable.name}
        </span>
        <span className="variable-value ellipsis">{variable.value}</span>
      </button>
      {open && <Children reference={reference} path={path} depth={depth + 1} />}
    </>
  );
}

export function Children({
  reference,
  path,
  depth,
}: {
  reference: number;
  path: string;
  depth: number;
}) {
  const children = useDebug((s) => s.children[reference]);
  if (!children) return null;
  return (
    <>
      {children.slice(0, 500).map((child, index) => (
        <VariableRow
          key={`${child.name}-${index}`}
          variable={child}
          path={`${path}/${child.name}`}
          depth={depth}
        />
      ))}
      {children.length > 500 && <p className="muted list-row">{children.length - 500} more…</p>}
    </>
  );
}

/** Output of the debuggee and a prompt to evaluate expressions in the paused program. */
import { Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { IconButton } from '../components/IconButton';
import { reportError } from '../state/ui';
import { clearConsole, evaluateInConsole, useDebug } from './store';
import { VariableRow } from './VariableTree';

export function DebugConsoleActions() {
  return <IconButton icon={Trash2} label="Clear console" onClick={clearConsole} />;
}

/** Submitted lines, for the arrow keys. */
const history: string[] = [];

export function DebugConsole() {
  const entries = useDebug((s) => s.console);
  const status = useDebug((s) => s.status);
  const [value, setValue] = useState('');
  const [recall, setRecall] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  useEffect(() => {
    const element = scroller.current;
    if (element && stick.current) element.scrollTop = element.scrollHeight;
  }, [entries]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && value.trim()) {
      history.push(value);
      setValue('');
      setRecall(0);
      stick.current = true;
      evaluateInConsole(value).catch(reportError);
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const next = Math.min(
        history.length,
        Math.max(0, recall + (event.key === 'ArrowUp' ? 1 : -1)),
      );
      setRecall(next);
      setValue(next ? history[history.length - next]! : '');
    }
  };

  return (
    <div className="debug-console">
      <div
        className="debug-output selectable"
        ref={scroller}
        onScroll={(e) => {
          const t = e.currentTarget;
          stick.current = t.scrollHeight - t.scrollTop - t.clientHeight < 20;
        }}
      >
        {entries.map((entry) =>
          entry.variable?.variablesReference ? (
            <VariableRow
              key={entry.id}
              variable={{ ...entry.variable, name: '' }}
              path={`console/${entry.id}`}
              depth={0}
            />
          ) : (
            <span key={entry.id} className={`console-${entry.kind}`}>
              {entry.kind === 'input'
                ? `› ${entry.text}\n`
                : entry.kind === 'result' || entry.kind === 'error'
                  ? `${entry.text.replace(/\n$/, '')}\n`
                  : entry.text}
            </span>
          ),
        )}
      </div>
      <input
        aria-label="Evaluate expression"
        className="debug-input"
        placeholder={
          status === 'inactive'
            ? 'Start debugging to evaluate expressions'
            : 'Evaluate an expression'
        }
        value={value}
        disabled={status === 'inactive'}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={onKeyDown}
        spellCheck={false}
      />
    </div>
  );
}

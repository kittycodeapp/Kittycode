/** Run and Debug: configurations, variables, watches, call stack and breakpoints. */
import { Play, Plus, Settings2, Trash2, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { executeCommand } from '../commands/registry';
import { IconButton } from '../components/IconButton';
import { openFile } from '../editor/actions';
import { basename, isInside } from '../lib/paths';
import { prompt, reportError } from '../state/ui';
import { useWorkspace } from '../state/workspace';
import {
  editConfigurations,
  enabledExceptionFilters,
  isScopeOpen,
  activeConfiguration,
  loadConfigurations,
  removeAllBreakpoints,
  selectConfiguration,
  selectFrame,
  selectThread,
  setExpanded,
  setWatches,
  toggleFilter,
  updateBreakpoint,
  useDebug,
  loadChildren,
} from './store';
import { Children, VariableRow } from './VariableTree';

function Section({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section aria-label={title}>
      <header className="section-header">
        <button onClick={() => setOpen(!open)} aria-expanded={open}>
          {title}
        </button>
        <span>{actions}</span>
      </header>
      {open && children}
    </section>
  );
}

export function DebugActions() {
  return (
    <IconButton
      icon={Settings2}
      label="Open launch.json"
      onClick={() => void editConfigurations().catch(reportError)}
    />
  );
}

function Launcher() {
  const { configs, selected, status, configError } = useDebug();
  // While debugging, the controls are in the floating toolbar.
  if (status !== 'inactive') return null;
  return (
    <div className="debug-launcher">
      <button
        className="button primary"
        disabled={!configs.length}
        onClick={() => void executeCommand('workbench.action.debug.start')}
      >
        <Play size={14} /> Start
      </button>
      <select
        aria-label="Debug configuration"
        value={activeConfiguration(configs, selected)?.name ?? ''}
        disabled={!configs.length}
        onChange={(e) => selectConfiguration(e.target.value)}
      >
        {configs.map((c) => (
          <option key={c.name} value={c.name}>
            {c.name}
          </option>
        ))}
        {!configs.length && <option value="">No configuration</option>}
      </select>
      {configError && <p className="error selectable">{configError}</p>}
      {!configs.length && !configError && (
        <p className="muted">
          Open a Python or C file, or a Cargo project, or{' '}
          <button className="link" onClick={() => void editConfigurations().catch(reportError)}>
            create a launch.json
          </button>
          .
        </p>
      )}
    </div>
  );
}

function Variables() {
  const scopes = useDebug((s) => s.scopes);
  const expanded = useDebug((s) => s.expanded);
  const status = useDebug((s) => s.status);
  // Paused while only the debugger's own code was running: there is no frame to show.
  const nothingOfOurs = useDebug((s) => s.threads.length > 0 && !s.frames.length);
  return (
    <Section title="Variables">
      {scopes.map((scope) => {
        const open = isScopeOpen(scope, expanded);
        return (
          <div key={scope.name}>
            <button
              className="variable-row scope"
              aria-expanded={open}
              onClick={() => {
                setExpanded(scope.name, !open);
                if (!open) loadChildren(scope.variablesReference).catch(reportError);
              }}
            >
              {scope.name}
            </button>
            {open && <Children reference={scope.variablesReference} path={scope.name} depth={1} />}
          </div>
        );
      })}
      {!scopes.length && (
        <p className="muted list-row">
          {status !== 'stopped'
            ? 'Shown while the program is paused.'
            : nothingOfOurs
              ? 'No variables.'
              : 'Loading…'}
        </p>
      )}
    </Section>
  );
}

function Watches() {
  const watches = useDebug((s) => s.watches);
  const expressions = watches.map((w) => w.expression);
  const add = async () => {
    const value = await prompt('Watch expression', { placeholder: 'e.g. items.len()' });
    if (value?.trim()) setWatches([...expressions, value.trim()]);
  };
  return (
    <Section
      title="Watch"
      actions={<IconButton icon={Plus} label="Add expression" onClick={() => void add()} />}
    >
      {watches.map((watch, index) => (
        <div key={index} className="watch-row">
          {watch.result ? (
            <VariableRow variable={watch.result} path={`watch/${watch.expression}`} depth={0} />
          ) : (
            <div className="variable-row">
              <span className="twisty" />
              <span className="variable-name">{watch.expression}</span>
              <span className="variable-value ellipsis error">
                {watch.error ?? 'not available'}
              </span>
            </div>
          )}
          <IconButton
            icon={X}
            size={13}
            label="Remove expression"
            onClick={() => setWatches(expressions.filter((_, i) => i !== index))}
          />
        </div>
      ))}
    </Section>
  );
}

function CallStack() {
  const { frames, frameId, threads, threadId, stoppedReason, status } = useDebug();
  const roots = useWorkspace((s) => s.roots);
  // Library frames, and those without source, are dimmed.
  const foreign = (path?: string) => !path || !roots.some((root) => isInside(path, root));
  return (
    <Section title="Call Stack">
      {status === 'running' && <p className="muted list-row">Running…</p>}
      {stoppedReason && <p className="stop-reason">Paused: {stoppedReason}</p>}
      {threads.length > 1 && (
        <select
          aria-label="Thread"
          value={threadId ?? ''}
          onChange={(e) => void selectThread(Number(e.target.value)).catch(reportError)}
        >
          {threads.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      )}
      {status === 'stopped' && threads.length > 0 && !frames.length && (
        <p className="muted list-row wrap">
          None of your code is running at this moment. Continue, then pause again.
        </p>
      )}
      <ul>
        {frames.map((frame) => (
          <li key={frame.id}>
            <button
              className={`list-row frame${frame.id === frameId ? ' selected' : ''}${
                frame.presentationHint === 'subtle' || foreign(frame.source?.path) ? ' subtle' : ''
              }`}
              onClick={() => void selectFrame(frame.id).catch(reportError)}
              title={frame.source?.path}
            >
              <span className="ellipsis">{frame.name}</span>
              {frame.source && (
                <span className="muted ellipsis">
                  {frame.source.path ? basename(frame.source.path) : frame.source.name}:{frame.line}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Breakpoints() {
  const breakpoints = useDebug((s) => s.breakpoints);
  const filters = useDebug((s) => s.filters);
  useDebug((s) => s.enabledFilters);
  const enabled = enabledExceptionFilters();
  return (
    <Section
      title="Breakpoints"
      actions={
        <IconButton icon={Trash2} label="Remove all breakpoints" onClick={removeAllBreakpoints} />
      }
    >
      <ul>
        {filters.map((f) => (
          <li key={f.filter}>
            <label className="list-row">
              <input
                type="checkbox"
                checked={enabled.includes(f.filter)}
                onChange={() => toggleFilter(f.filter)}
              />
              <span className="ellipsis">{f.label}</span>
            </label>
          </li>
        ))}
        {breakpoints.map((b) => (
          <li key={`${b.path}:${b.line}`} className="breakpoint-row">
            <input
              type="checkbox"
              aria-label="Enabled"
              checked={b.enabled}
              onChange={() => updateBreakpoint(b.path, b.line, { enabled: !b.enabled })}
            />
            <button
              className="change-name"
              title={b.state?.message ?? b.path}
              onClick={() => void openFile(b.path, { line: b.line })}
            >
              <span className="ellipsis">{basename(b.path)}</span>
              <span className="muted">{b.line}</span>
              <span className="muted ellipsis">
                {b.logMessage ? `log: ${b.logMessage}` : (b.condition ?? '')}
              </span>
            </button>
            <IconButton
              icon={X}
              size={13}
              label="Remove breakpoint"
              onClick={() => updateBreakpoint(b.path, b.line, null)}
            />
          </li>
        ))}
      </ul>
      {!breakpoints.length && !filters.length && (
        <p className="muted list-row">Click left of a line number to add one.</p>
      )}
    </Section>
  );
}

export function DebugView() {
  // The launch configurations may have changed outside the IDE since they were read.
  useEffect(() => void loadConfigurations().catch(console.warn), []);

  return (
    <div className="debug-view">
      <Launcher />
      <Variables />
      <Watches />
      <CallStack />
      <Breakpoints />
    </div>
  );
}

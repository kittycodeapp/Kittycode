import { ArrowDown, ArrowUp, Columns2, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import '@xterm/xterm/css/xterm.css';
import { IconButton } from '../components/IconButton';
import { api } from '../ipc';
import { quickPick, reportError } from '../state/ui';
import { updateSetting } from '../settings/store';
import {
  activeSession,
  closeSession,
  newTerminal,
  useTerminals,
  type Session,
} from './store';

async function pickShell() {
  const shells = await api.terminal.shells();
  const path = await quickPick(
    'Default shell for new terminals',
    shells.map((s) => ({ id: s.path, label: s.name, detail: s.path })),
  );
  if (path) {
    await updateSetting('terminal.shell', path);
    await newTerminal();
  }
}

export function TerminalActions() {
  const active = useTerminals((s) => s.activeSession);
  return (
    <>
      <IconButton icon={Plus} label="New terminal" onClick={() => void newTerminal()} />
      <button className="text-button" onClick={() => void pickShell().catch(reportError)}>
        Shell
      </button>
      <IconButton
        icon={Columns2}
        label="Split terminal"
        disabled={!active}
        onClick={() => void newTerminal({ split: true })}
      />
      <IconButton
        icon={Trash2}
        label="Kill terminal"
        disabled={!active}
        onClick={() => active && closeSession(active)}
      />
    </>
  );
}

function Pane({ session, active }: { session: Session; active: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current!;
    host.append(session.element);
    if (!session.term.element) session.term.open(session.element);
    const observer = new ResizeObserver(() => {
      if (host.clientWidth && host.clientHeight) session.fit.fit();
    });
    observer.observe(host);
    return () => {
      observer.disconnect();
      session.element.remove();
    };
  }, [session]);
  useEffect(() => {
    if (active) session.term.focus();
  }, [active, session]);
  return (
    <div
      ref={ref}
      className={`terminal-pane${active ? ' active' : ''}`}
      onPointerDown={() => useTerminals.setState({ activeSession: session.id })}
    />
  );
}

function FindBar() {
  const [query, setQuery] = useState('');
  const find = (previous: boolean) => {
    const search = activeSession()?.search;
    if (previous) search?.findPrevious(query);
    else search?.findNext(query);
  };
  const close = () => {
    activeSession()?.search.clearDecorations();
    useTerminals.setState({ finding: false });
    activeSession()?.term.focus();
  };
  return (
    <div className="terminal-find popup" data-capture-keys>
      <input
        className="field compact"
        autoFocus
        value={query}
        placeholder="Find in terminal"
        onChange={(e) => {
          setQuery(e.target.value);
          activeSession()?.search.findNext(e.target.value, { incremental: true });
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') find(e.shiftKey);
          if (e.key === 'Escape') close();
        }}
      />
      <IconButton icon={ArrowUp} label="Previous match" onClick={() => find(true)} />
      <IconButton icon={ArrowDown} label="Next match" onClick={() => find(false)} />
      <IconButton icon={X} label="Close find" onClick={close} />
    </div>
  );
}

export function TerminalView() {
  const { sessions, tabs, activeTab, activeSession: active, finding } = useTerminals();
  const tab = tabs.find((t) => t.id === activeTab);
  const started = useRef(false);

  // Showing the view for the first time starts a shell.
  useEffect(() => {
    if (!started.current && !useTerminals.getState().tabs.length) void newTerminal();
    started.current = true;
  }, []);

  return (
    <div className="terminal-view">
      <div className="terminal-panes">
        {finding && <FindBar />}
        {tab?.sessions.map((id) => (
          <Pane key={id} session={sessions[id]!} active={id === active} />
        ))}
        {!tab && (
          <div className="empty">
            <button className="button primary" onClick={() => void newTerminal()}>
              New Terminal
            </button>
          </div>
        )}
      </div>
      {tabs.length > 1 && (
        <ul className="terminal-list" aria-label="Terminals">
          {tabs.flatMap((t) =>
            t.sessions.map((id, index) => (
              <li key={id}>
                <button
                  className={`list-row${id === active ? ' selected' : ''}`}
                  onClick={() => useTerminals.setState({ activeTab: t.id, activeSession: id })}
                >
                  <span className="muted">{t.sessions.length > 1 ? (index ? '└' : '┌') : ''}</span>
                  <span className="ellipsis">{sessions[id]!.title}</span>
                </button>
              </li>
            )),
          )}
        </ul>
      )}
    </div>
  );
}

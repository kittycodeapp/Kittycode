import { ArrowLeft, Bot, RefreshCw, RotateCw, Square } from 'lucide-react';
import { useEffect, useRef } from 'react';
import '@xterm/xterm/css/xterm.css';
import { IconButton } from '../components/IconButton';
import { useTerminals, type Session } from '../terminal/store';
import { agent, AGENTS, type Agent, type AgentId } from './catalog';
import { detect, install, signIn, stop, useAgents, work, type Run } from './store';

export function AgentsActions() {
  const checking = useAgents((s) => s.checking);
  return (
    <IconButton
      icon={RefreshCw}
      label="Look for installed agents again"
      disabled={checking}
      onClick={() => void detect(true)}
    />
  );
}

function Logo({ of }: { of: Agent }) {
  return (
    <span className="agent-logo" aria-hidden>
      {of.icon ? (
        <svg viewBox="0 0 24 24" fill="currentColor">
          <path d={of.icon.path} />
        </svg>
      ) : (
        <Bot />
      )}
    </span>
  );
}

function Row({ of }: { of: Agent }) {
  const program = useAgents((s) => s.found?.programs[of.id]);
  const run = useAgents((s) => s.runs[of.id]);
  const running = run && run.exit === undefined;
  return (
    <li className="agent" data-agent={of.id}>
      <Logo of={of} />
      <span className="agent-name">
        <strong>{of.name}</strong>
        <span className="muted">{of.program}</span>
      </span>
      {running ? (
        <button
          className="button small primary"
          onClick={() => useAgents.setState({ shown: of.id })}
        >
          Show
        </button>
      ) : program ? (
        <button className="button small primary" onClick={() => void work(of.id)}>
          Open
        </button>
      ) : (
        <button className="button small" onClick={() => void install(of.id)}>
          Install
        </button>
      )}
      {program && !running && (
        <div className="agent-more">
          {of.signIn ? (
            <button className="text-button" onClick={() => void signIn(of.id)}>
              Sign in
            </button>
          ) : (
            <span className="muted">Asks you to sign in when it first starts.</span>
          )}
        </div>
      )}
    </li>
  );
}

function AgentTerminal({ session }: { session: Session }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = ref.current!;
    host.append(session.element);
    if (!session.term.element) session.term.open(session.element);
    const observer = new ResizeObserver(() => {
      if (host.clientWidth && host.clientHeight) session.fit.fit();
    });
    observer.observe(host);
    session.term.focus();
    return () => {
      observer.disconnect();
      session.element.remove();
    };
  }, [session]);
  return <div ref={ref} className="terminal-pane" />;
}

/** What to do once the program in the terminal has ended. */
function Ended({ of, run }: { of: Agent; run: Run }) {
  const program = useAgents((s) => s.found?.programs[of.id]);
  const checking = useAgents((s) => s.checking);
  const worked = run.exit === 0;
  const installed = !worked
    ? 'The installer did not finish. The terminal says why.'
    : checking
      ? 'Looking for the program…'
      : program
        ? `${of.name} is installed.`
        : 'The installer ended, but the program was not found. The terminal says what happened.';
  const message =
    run.task === 'install'
      ? installed
      : run.task === 'signIn'
        ? worked
          ? 'You are signed in.'
          : 'Signing in did not finish. The terminal says why.'
        : 'The session has ended.';
  return (
    <div className="agent-ended" role="status">
      <span>{message}</span>
      {run.task === 'install' && program && of.signIn ? (
        <button className="button small primary" onClick={() => void signIn(of.id)}>
          Sign in
        </button>
      ) : (
        program && (
          <button className="button small primary" onClick={() => void work(of.id)}>
            {run.task === 'work' ? 'Start again' : 'Open'}
          </button>
        )
      )}
    </div>
  );
}

function Running({ id, run }: { id: AgentId; run: Run }) {
  const session = useTerminals((s) => s.sessions[run.session]);
  const of = agent(id);
  if (!session) return null;
  return (
    <div className="agent-run">
      <div className="agent-bar">
        <IconButton
          icon={ArrowLeft}
          label="All agents"
          onClick={() => useAgents.setState({ shown: null })}
        />
        <Logo of={of} />
        <span className="ellipsis">{of.name}</span>
        <div className="spacer" />
        {run.task === 'work' && (
          <IconButton icon={RotateCw} label="Start again" onClick={() => void work(id)} />
        )}
        <IconButton
          icon={Square}
          size={13}
          label="Stop and close"
          onClick={() => {
            stop(id);
            useAgents.setState({ shown: null });
          }}
        />
      </div>
      <AgentTerminal key={session.id} session={session} />
      {run.exit !== undefined && <Ended of={of} run={run} />}
    </div>
  );
}

export function AgentsView() {
  const { found, shown, runs } = useAgents();
  const run = shown ? runs[shown] : undefined;

  useEffect(() => {
    if (!useAgents.getState().found) void detect(false);
  }, []);

  if (shown && run) return <Running id={shown} run={run} />;
  return (
    <div className="agents">
      <p className="muted">
        These are the providers&apos; own programs. They run here in your folder and sign you in
        with the provider; KittyCode never sees your password.
      </p>
      {!found ? (
        <p className="empty">Looking for installed agents…</p>
      ) : (
        <ul className="agent-list">
          {AGENTS.map((entry) => (
            <Row key={entry.id} of={entry} />
          ))}
        </ul>
      )}
    </div>
  );
}

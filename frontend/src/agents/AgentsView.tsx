import { ArrowLeft, Bot, RefreshCw, RotateCw, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import '@xterm/xterm/css/xterm.css';
import { IconButton } from '../components/IconButton';
import { useTerminals, type Session } from '../terminal/store';
import { agent, AGENTS, type Agent, type AgentId } from './catalog';
import { connect, detect, lastHeard, signIn, stop, useAgents, work, type Run } from './store';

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
  const connected = useAgents((s) => s.connected[of.id]);
  const run = useAgents((s) => s.runs[of.id]);
  const running = run && run.exit === undefined;
  const asking = !!program && connected === undefined;
  const needsSignIn = !program || connected === false;
  return (
    <li className="agent" data-agent={of.id}>
      <Logo of={of} />
      <span className="agent-name">
        <strong>{of.name}</strong>
        {program && connected ? (
          <span className="agent-connected">Connected</span>
        ) : (
          <span className="muted">{of.program}</span>
        )}
      </span>
      {running ? (
        <button
          className="button small primary"
          onClick={() => useAgents.setState({ shown: of.id })}
        >
          Show
        </button>
      ) : asking ? (
        <button className="button small" disabled>
          Checking…
        </button>
      ) : needsSignIn ? (
        <button className="button small primary" onClick={() => void connect(of.id)}>
          Connect
        </button>
      ) : (
        <button className="button small" onClick={() => void work(of.id)}>
          Open
        </button>
      )}
      {program && !running && !asking && connected !== true && (
        <div className="agent-more">
          {!of.signIn ? (
            <span className="muted">Asks you to sign in when it first starts.</span>
          ) : needsSignIn ? (
            <span className="muted">Not connected yet.</span>
          ) : (
            <button className="text-button" onClick={() => void signIn(of.id)}>
              Sign in
            </button>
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

const elapsed = (ms: number) => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/** Says what is going on from the first moment: an installer can stay silent for minutes. */
function Progress({ of, run }: { of: Agent; run: Run }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  const heard = lastHeard(of.id);
  // A running agent speaks for itself once it has drawn something.
  if (run.task === 'work' && heard) return null;
  const quiet = now - (heard ?? run.startedAt) > 8000;
  const title = {
    install: `Installing ${of.name}…`,
    signIn: `Connecting to ${of.name}…`,
    work: `Starting ${of.name}…`,
  }[run.task];
  const hint = {
    install: quiet
      ? 'The download shows no progress and can take a few minutes. Answer any question below.'
      : 'The installer runs below.',
    signIn: 'Follow the terminal below. Signing in usually finishes in your browser.',
    work: quiet ? 'This takes longer than usual.' : '',
  }[run.task];
  return (
    <div className="agent-progress" role="status">
      <span className="agent-spinner" aria-hidden />
      <div>
        <div>
          <strong>{title}</strong> <span className="muted">{elapsed(now - run.startedAt)}</span>
        </div>
        {hint && <div className="muted">{hint}</div>}
      </div>
    </div>
  );
}

/** What to do once the program in the terminal has ended. */
function Ended({ of, run }: { of: Agent; run: Run }) {
  const program = useAgents((s) => s.found?.programs[of.id]);
  const checking = useAgents((s) => s.checking);
  const connected = useAgents((s) => s.connected[of.id]);
  const worked = run.exit === 0;
  const asking = run.task === 'signIn' && connected === undefined;
  // Where the program cannot say, its exit code has to do.
  const refused = run.task === 'signIn' && (connected === false || (connected === null && !worked));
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
      : run.task !== 'signIn'
        ? 'The session has ended.'
        : asking
          ? 'Checking…'
          : refused
            ? 'Signing in did not finish. The terminal says why.'
            : connected
              ? `Connected to ${of.name}.`
              : 'You are signed in.';
  return (
    <div className="agent-ended" role="status">
      <span>{message}</span>
      {run.task === 'install' && program && of.signIn ? (
        <button className="button small primary" onClick={() => void signIn(of.id)}>
          Sign in
        </button>
      ) : (
        program &&
        !asking &&
        (refused ? (
          <button className="button small primary" onClick={() => void signIn(of.id)}>
            Try again
          </button>
        ) : (
          <button className="button small primary" onClick={() => void work(of.id)}>
            {run.task === 'work' ? 'Start again' : 'Open'}
          </button>
        ))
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
      {run.exit === undefined && <Progress key={run.session} of={of} run={run} />}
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

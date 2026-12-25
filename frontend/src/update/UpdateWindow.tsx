/** The window about updates: looking, downloading, ready to restart, and what is new. */
import { ArrowRight } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useUi } from '../state/ui';
import {
  closeUpdateWindow,
  installUpdate,
  retryUpdate,
  useUpdate,
  type UpdateState,
} from './index';

function heading({ phase, version }: UpdateState): string {
  switch (phase) {
    case 'checking':
      return 'Looking for a new version';
    case 'current':
      return 'You’re up to date';
    case 'downloading':
      return `KittyCode ${version} is here`;
    case 'ready':
      return `KittyCode ${version} is ready`;
    case 'installing':
      return `Installing KittyCode ${version}`;
    case 'failed':
      return 'The update didn’t work';
    case 'installed':
      return `Welcome to KittyCode ${version}`;
  }
}

function status({ phase, version, progress, error }: UpdateState): string | null {
  switch (phase) {
    case 'checking':
      return 'This only takes a moment.';
    case 'current':
      return `KittyCode ${version} is the newest version.`;
    case 'downloading':
      return progress === null ? 'Downloading…' : `Downloading… ${progress}%`;
    case 'ready':
      return 'KittyCode restarts to finish. It takes a few seconds.';
    case 'installing':
      return 'It opens again by itself.';
    case 'failed':
      return error;
    case 'installed':
      return null;
  }
}

function Buttons({ state }: { state: UpdateState }) {
  const { phase } = state;
  if (phase === 'installing') return null;
  if (phase === 'downloading' || phase === 'ready')
    return (
      <>
        <button className="button" onClick={closeUpdateWindow}>
          Later
        </button>
        <button
          className="button primary"
          disabled={phase !== 'ready'}
          onClick={() => void installUpdate()}
        >
          Restart and update
        </button>
      </>
    );
  if (phase === 'failed')
    return (
      <>
        <button className="button" onClick={closeUpdateWindow}>
          Close
        </button>
        <button className="button primary" onClick={() => void retryUpdate()}>
          Try again
        </button>
      </>
    );
  return (
    <button
      className={`button${phase === 'installed' ? ' primary' : ''}`}
      onClick={closeUpdateWindow}
    >
      {phase === 'installed' ? 'Start coding' : 'Close'}
    </button>
  );
}

function Window() {
  const state = useUpdate();
  const box = useRef<HTMLDivElement>(null);
  const { phase, version, from, notes, progress } = state;
  const line = status(state);
  // How far these are, nobody knows.
  const unknown = phase === 'checking' || phase === 'installing';

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    // The window itself, not a button: someone typing must not restart the program with Enter.
    box.current?.focus();
    return () => before?.focus();
  }, []);

  return (
    <div
      className="modal-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && closeUpdateWindow()}
    >
      <div
        ref={box}
        className={`update-window popup ${phase}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-title"
        tabIndex={-1}
        onKeyDown={(event) => event.key === 'Escape' && closeUpdateWindow()}
      >
        <img
          className="update-cat"
          src={`${import.meta.env.BASE_URL}favicon.svg`}
          alt=""
          width={76}
          height={76}
        />
        <h2 id="update-title">{heading(state)}</h2>
        {from && phase !== 'current' && phase !== 'checking' && (
          <p className="update-versions">
            <span>{from}</span>
            <ArrowRight size={14} aria-label="to" />
            <span>{version}</span>
          </p>
        )}
        {line && (
          <p className="update-status" role="status">
            {line}
          </p>
        )}
        {(phase === 'downloading' || unknown) && (
          <div
            className={`update-progress${unknown || progress === null ? ' unknown' : ''}`}
            role="progressbar"
            aria-label={phase === 'installing' ? 'Installation' : 'Download'}
            aria-valuenow={unknown ? undefined : (progress ?? undefined)}
          >
            <div style={{ width: `${progress ?? 0}%` }} />
          </div>
        )}
        {notes.length > 0 && phase !== 'failed' && phase !== 'checking' && (
          <section className="update-notes">
            <h3>What’s new</h3>
            <ul>
              {notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </section>
        )}
        {phase !== 'installing' && (
          <div className="update-buttons">
            <Buttons state={state} />
          </div>
        )}
      </div>
    </div>
  );
}

export function UpdateWindow() {
  const open = useUpdate((state) => state.open);
  // A question already on screen, "Trust folder" at start say, is answered first.
  const waiting = useUi((state) => state.dialog !== null);
  return open && !waiting ? <Window /> : null;
}

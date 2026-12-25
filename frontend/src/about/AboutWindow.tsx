/** "About KittyCode": the cat, what is running, and where to go. */
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { openUrl } from '@tauri-apps/plugin-opener';
import { useEffect, useRef } from 'react';
// The logo itself rather than a picture of it, so that the cursors it has for eyes can blink.
import cat from '../../public/favicon.svg?raw';
import { MARKETPLACE } from '../extensions/market';
import type { AppInfo } from '../ipc';
import { notify, reportError, useUi } from '../state/ui';
import { checkForUpdates } from '../update';
import { closeAbout, facts, useAbout } from './index';

const REPOSITORY = 'https://github.com/kittycodeapp/Kittycode';
const LINKS: [string, string][] = [
  ['Website', 'https://kittycode.dev/'],
  ['Source code', REPOSITORY],
  ['Plugins', MARKETPLACE],
  ['Report a problem', `${REPOSITORY}/issues`],
];

function Window({ info }: { info: AppInfo }) {
  const box = useRef<HTMLDivElement>(null);
  const rows = facts(info);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => before?.focus();
  }, []);

  const copy = () =>
    void writeText(['KittyCode', ...rows.map(([name, value]) => `${name}: ${value}`)].join('\n'))
      .then(() => notify('Copied.', 'success'))
      .catch(reportError);

  return (
    <div
      className="modal-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && closeAbout()}
    >
      <div
        ref={box}
        className="about-window popup"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
        tabIndex={-1}
        onKeyDown={(event) => event.key === 'Escape' && closeAbout()}
      >
        <span className="about-cat" aria-hidden="true" dangerouslySetInnerHTML={{ __html: cat }} />
        <h2 id="about-title">KittyCode</h2>
        <p className="muted">A cozy, open source IDE.</p>
        <dl className="about-facts selectable">
          {rows.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <nav className="about-links" aria-label="Links">
          {LINKS.map(([text, url]) => (
            <a
              key={url}
              href={url}
              title={url}
              onClick={(event) => {
                event.preventDefault();
                void openUrl(url).catch(reportError);
              }}
            >
              {text}
            </a>
          ))}
        </nav>
        <div className="about-buttons">
          <button className="button" onClick={copy}>
            Copy info
          </button>
          <button
            className="button"
            onClick={() => {
              closeAbout();
              void checkForUpdates('asked');
            }}
          >
            Check for updates
          </button>
          <button className="button primary" onClick={closeAbout}>
            Close
          </button>
        </div>
        <p className="about-legal muted">
          © 2026 KittyCode contributors. Free under the MIT license.
        </p>
      </div>
    </div>
  );
}

export function AboutWindow() {
  const open = useAbout((state) => state.open);
  const info = useAbout((state) => state.info);
  const waiting = useUi((state) => state.dialog !== null);
  return open && info && !waiting ? <Window info={info} /> : null;
}

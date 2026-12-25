/** The page of one extension: what it is, what it may do, and what its README says. */
import { openUrl } from '@tauri-apps/plugin-opener';
import { useEffect, useState } from 'react';
import { Markdown } from '../components/Markdown';
import { api } from '../ipc';
import { reportError } from '../state/ui';
import { ExtensionButtons } from './ExtensionButtons';
import { ExtensionIcon } from './ExtensionIcon';
import { items, publisherName, publisherUrl, type Item } from './listing';
import { contributedCommands, PERMISSIONS } from './manifest';
import { loadMarket, useMarket } from './market';
import { useExtensions } from './store';

const SOURCES = 'https://github.com/kittycodeapp/Kittycode/tree/main/extensions/';

const link = (url: string, text: string) => (
  <a
    href={url}
    title={url}
    onClick={(event) => {
      event.preventDefault();
      void openUrl(url).catch(reportError);
    }}
  >
    {text}
  </a>
);

/** An installed one brings its own README; for the others the marketplace is asked. */
function useReadme(id: string, installed: string | null, listed: boolean): string | null {
  const [readme, setReadme] = useState<{ of: string; text: string } | null>(null);
  const of = `${id}@${installed ?? ''}`;
  useEffect(() => {
    let current = true;
    const nothing = () => '';
    const offered = () => (listed ? api.market.readme(id).catch(nothing) : '');
    const read =
      installed === null
        ? Promise.resolve(offered())
        : api.ext.readAsset(id, 'README.md').catch(offered);
    void read.then((text) => current && setReadme({ of, text }));
    return () => {
      current = false;
    };
  }, [id, installed, listed, of]);
  return readme?.of === of ? readme.text : null;
}

function Page({ item }: { item: Item }) {
  const failure = useExtensions((s) => s.failures[item.id]);
  const readme = useReadme(item.id, item.installed?.manifest.version ?? null, item.listed);
  const commands = item.installed ? contributedCommands(item.installed) : [];
  const url = publisherUrl(item);
  const name = publisherName(item.publisher);
  return (
    <div className="extension-page" data-extension={item.id}>
      <header>
        <ExtensionIcon id={item.id} name={item.name} size={96} />
        <div>
          <h1 className="selectable">{item.name}</h1>
          <p className="extension-facts muted">
            <span>{url ? link(url, name) : name}</span>
            <span>Version {item.version}</span>
            {item.downloads !== null && (
              <span>
                {item.downloads} {item.downloads === 1 ? 'download' : 'downloads'}
              </span>
            )}
            {item.license && <span>{item.license} license</span>}
            {item.listed && <span>{link(`${SOURCES}${item.id}`, 'Source code')}</span>}
          </p>
          <p className="selectable">{item.description}</p>
          <div className="extension-buttons">
            <ExtensionButtons item={item} />
          </div>
          {failure && <p className="error selectable">{failure}</p>}
        </div>
      </header>
      <section aria-label="Permissions">
        <h2>What it can do</h2>
        {item.permissions.length ? (
          <ul>
            {item.permissions.map((permission) => (
              <li key={permission}>{PERMISSIONS[permission]}</li>
            ))}
          </ul>
        ) : (
          <p className="muted">It asks for no permissions.</p>
        )}
      </section>
      {commands.length > 0 && (
        <section aria-label="Commands">
          <h2>Commands</h2>
          <ul>
            {commands.map((command) => (
              <li key={command.command}>{command.title}</li>
            ))}
          </ul>
        </section>
      )}
      {/* Not every extension brings one. */}
      {readme !== '' && (
        <section aria-label="Readme">
          {readme === null ? (
            <p className="muted">Loading the description…</p>
          ) : (
            <Markdown text={readme} />
          )}
        </section>
      )}
    </div>
  );
}

export function ExtensionPage({ id }: { id: string }) {
  const installed = useExtensions((s) => s.installed);
  const listed = useMarket((s) => s.listed);
  const loading = useMarket((s) => s.loading);

  useEffect(() => {
    if (useMarket.getState().listed === null) void loadMarket();
  }, []);

  const item = items(installed, listed ?? []).find((other) => other.id === id);
  if (item) return <Page item={item} />;
  return (
    <p className="empty">
      {loading
        ? 'Loading…'
        : 'This extension is not installed, and the marketplace has no such one.'}
    </p>
  );
}

/** The side bar of extensions: a search, what is installed and what the marketplace has. */
import { Download, FolderInput, RefreshCw, Search, Store } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { IconButton } from '../components/IconButton';
import { openExtensionPage } from '../editor/actions';
import { useSetting } from '../settings/store';
import { reportError } from '../state/ui';
import { ExtensionButtons } from './ExtensionButtons';
import { ExtensionIcon } from './ExtensionIcon';
import { items, matches, publisherName, type Item } from './listing';
import { loadMarket, openMarketplace, useMarket } from './market';
import { installFromFolder, refreshExtensions, useExtensions } from './store';

export function ExtensionActions() {
  return (
    <>
      <IconButton icon={Store} label="Open the marketplace website" onClick={openMarketplace} />
      <IconButton
        icon={FolderInput}
        label="Install from folder"
        onClick={() => void installFromFolder().catch(reportError)}
      />
      <IconButton
        icon={RefreshCw}
        label="Refresh"
        onClick={() => {
          void refreshExtensions();
          void loadMarket();
        }}
      />
    </>
  );
}

function Card({ item }: { item: Item }) {
  const failure = useExtensions((s) => s.failures[item.id]);
  const open = () => openExtensionPage(item.id, item.name);
  const { installed } = item;
  return (
    <li
      className="extension-card"
      data-extension={item.id}
      data-enabled={installed?.enabled}
      // The whole card opens the page; its buttons do their own thing.
      onClick={(event) => !(event.target as Element).closest('button') && open()}
    >
      <ExtensionIcon id={item.id} name={item.name} />
      <div className="extension-body">
        <button className="extension-open" onClick={open}>
          <span className="extension-title">
            <strong className="ellipsis">{item.name}</strong>
            <span className="muted">{item.version}</span>
          </span>
          <span className="muted ellipsis">{item.description}</span>
        </button>
        {failure && <p className="error selectable">{failure}</p>}
        {installed?.needsApproval && !installed.enabled && item.permissions.length > 0 && (
          <p className="muted">Waiting for your approval.</p>
        )}
        <div className="extension-foot">
          <span className="extension-meta muted">
            <span className="ellipsis">{publisherName(item.publisher)}</span>
            {item.downloads !== null && (
              <span className="extension-downloads" title={`Downloaded ${item.downloads} times`}>
                <Download size={11} aria-label="Downloads" />
                {item.downloads}
              </span>
            )}
          </span>
          <span className="extension-buttons">
            <ExtensionButtons item={item} menu />
          </span>
        </div>
      </div>
    </li>
  );
}

function Section({ title, list, children }: { title: string; list: Item[]; children?: ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <section aria-label={title}>
      <header className="section-header">
        <button onClick={() => setOpen(!open)} aria-expanded={open}>
          {title} <span className="muted">{list.length}</span>
        </button>
      </header>
      {open && (
        <>
          <ul>
            {list.map((item) => (
              <Card key={item.id} item={item} />
            ))}
          </ul>
          {children}
        </>
      )}
    </section>
  );
}

export function ExtensionsView() {
  const installed = useExtensions((s) => s.installed);
  const problems = useExtensions((s) => s.problems);
  const { listed, loading, error, retry } = useMarket();
  const switchedOn = useSetting<boolean>('extensions.enabled');
  const [query, setQuery] = useState('');
  const searching = query.trim() !== '';

  useEffect(() => {
    if (useMarket.getState().listed === null) void loadMarket();
  }, []);

  const all = items(installed, listed ?? []);
  const found = all.filter((item) => matches(item, query.trim()));
  const own = found.filter((item) => item.installed);
  const others = found.filter((item) => !item.installed);

  return (
    <div className="extensions-view">
      <label className="extensions-search">
        <Search size={14} aria-hidden="true" />
        <input
          type="search"
          placeholder="Search extensions"
          aria-label="Search extensions"
          spellCheck={false}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => event.key === 'Escape' && setQuery('')}
        />
      </label>
      {!switchedOn && (
        <p className="notice warning">Extensions are switched off in the settings.</p>
      )}
      <Section title="Installed" list={own}>
        {!installed.length && (
          <div className="extensions-empty">
            <p className="muted">Nothing is installed yet.</p>
            <button className="button" onClick={() => void installFromFolder().catch(reportError)}>
              Install from Folder…
            </button>
          </div>
        )}
      </Section>
      <Section title="Marketplace" list={others}>
        {loading && <p className="extensions-empty muted">Loading the marketplace…</p>}
        {error && !loading && (
          <div className="extensions-empty">
            <p className="muted selectable">{error}</p>
            {retry ? (
              <button className="button" onClick={() => void loadMarket()}>
                Try again
              </button>
            ) : (
              <button className="button" onClick={openMarketplace}>
                Browse the marketplace
              </button>
            )}
          </div>
        )}
        {listed && !loading && !others.length && (
          <p className="extensions-empty muted">
            {searching ? 'Nothing else matches.' : 'You have everything the marketplace offers.'}
          </p>
        )}
      </Section>
      {problems.map((problem) => (
        <p key={problem} className="error selectable list-row">
          {problem}
        </p>
      ))}
    </div>
  );
}

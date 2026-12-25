/** Installed extensions, what they may do, and switching them on and off. */
import { FolderInput, RefreshCw, Store } from 'lucide-react';
import { IconButton } from '../components/IconButton';
import type { InstalledExtension } from '../ipc';
import { useSetting } from '../settings/store';
import { reportError } from '../state/ui';
import { PERMISSIONS } from './manifest';
import { openMarketplace } from './market';
import {
  disableExtension,
  enableExtension,
  installFromFolder,
  refreshExtensions,
  uninstallExtension,
  useExtensions,
} from './store';

export function ExtensionActions() {
  return (
    <>
      <IconButton icon={Store} label="Browse marketplace" onClick={openMarketplace} />
      <IconButton
        icon={FolderInput}
        label="Install from folder"
        onClick={() => void installFromFolder().catch(reportError)}
      />
      <IconButton icon={RefreshCw} label="Refresh" onClick={() => void refreshExtensions()} />
    </>
  );
}

function Card({ extension }: { extension: InstalledExtension }) {
  const failure = useExtensions((s) => s.failures[extension.id]);
  const { manifest, enabled, needsApproval } = extension;
  return (
    <li className="extension-card" data-extension={extension.id}>
      <div className="extension-title">
        <strong className="ellipsis">{manifest.displayName}</strong>
        <span className="muted">{manifest.version}</span>
      </div>
      <div className="muted ellipsis" title={extension.id}>
        {manifest.publisher}
        {manifest.license && ` · ${manifest.license}`}
      </div>
      {manifest.description && <p>{manifest.description}</p>}
      {manifest.permissions.length > 0 && (
        <ul className="permissions">
          {manifest.permissions.map((permission) => (
            <li key={permission} title={PERMISSIONS[permission]}>
              {permission}
            </li>
          ))}
        </ul>
      )}
      {failure && <p className="error selectable">{failure}</p>}
      {needsApproval && enabled === false && manifest.permissions.length > 0 && (
        <p className="muted">Waiting for your approval.</p>
      )}
      <div className="extension-buttons">
        {enabled ? (
          <button
            className="button small"
            onClick={() => void disableExtension(extension).catch(reportError)}
          >
            Disable
          </button>
        ) : (
          <button
            className="button small primary"
            onClick={() => void enableExtension(extension).catch(reportError)}
          >
            Enable
          </button>
        )}
        <button
          className="button small"
          onClick={() => void uninstallExtension(extension).catch(reportError)}
        >
          Uninstall
        </button>
      </div>
    </li>
  );
}

export function ExtensionsView() {
  const installed = useExtensions((s) => s.installed);
  const problems = useExtensions((s) => s.problems);
  const loading = useSetting<boolean>('extensions.enabled');
  return (
    <div className="extensions-view">
      {!loading && <p className="notice warning">Extensions are switched off in the settings.</p>}
      <ul>
        {installed.map((extension) => (
          <Card key={extension.id} extension={extension} />
        ))}
      </ul>
      {!installed.length && (
        <div className="empty">
          <p>No extensions are installed.</p>
          <button className="button primary" onClick={openMarketplace}>
            Browse Marketplace
          </button>
          <button className="button" onClick={() => void installFromFolder().catch(reportError)}>
            Install from Folder…
          </button>
        </div>
      )}
      {problems.map((problem) => (
        <p key={problem} className="error selectable list-row">
          {problem}
        </p>
      ))}
    </div>
  );
}

/** What can be done with an extension, in the list and on its page. */
import { Settings } from 'lucide-react';
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { IconButton } from '../components/IconButton';
import { reportError, showMenu } from '../state/ui';
import type { Item } from './listing';
import { addFromMarket, useMarket } from './market';
import { disableExtension, enableExtension, uninstallExtension } from './store';

/** `menu` puts the rarer actions behind a gear, where there is little room. */
export function ExtensionButtons({ item, menu = false }: { item: Item; menu?: boolean }) {
  const adding = useMarket((s) => s.adding.includes(item.id));
  const { installed, update } = item;
  const small = menu ? ' small' : '';
  if (!installed)
    return (
      <button
        className={`button primary${small}`}
        disabled={adding}
        onClick={() => void addFromMarket(item.id)}
      >
        {adding ? 'Installing…' : 'Install'}
      </button>
    );
  const enable = () => void enableExtension(installed).catch(reportError);
  const disable = () => void disableExtension(installed).catch(reportError);
  const uninstall = () => void uninstallExtension(installed).catch(reportError);
  return (
    <>
      {update && (
        <button
          className={`button primary${small}`}
          disabled={adding}
          onClick={() => void addFromMarket(item.id)}
        >
          {adding ? 'Updating…' : `Update to ${update}`}
        </button>
      )}
      {!installed.enabled && (
        <button className={`button${update ? '' : ' primary'}${small}`} onClick={enable}>
          Enable
        </button>
      )}
      {menu ? (
        <IconButton
          icon={Settings}
          size={14}
          label={`Manage ${item.name}`}
          onClick={(event) =>
            showMenu(event, [
              installed.enabled
                ? { label: 'Disable', run: disable }
                : { label: 'Enable', run: enable },
              { label: 'Uninstall', run: uninstall, danger: true },
              { separator: true, label: '' },
              { label: 'Copy ID', run: () => void writeText(item.id).catch(reportError) },
            ])
          }
        />
      ) : (
        <>
          {installed.enabled && (
            <button className="button" onClick={disable}>
              Disable
            </button>
          )}
          <button className="button danger" onClick={uninstall}>
            Uninstall
          </button>
        </>
      )}
    </>
  );
}

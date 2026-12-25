import { PanelBottom, PanelLeft, Palette, Search } from 'lucide-react';
import { executeCommand } from '../commands/registry';
import { IconButton } from '../components/IconButton';
import { toggleContainer, useLayout } from '../state/layout';
import { useWorkspace, workspaceName } from '../state/workspace';
import { MenuBar } from './MenuBar';
import { WindowControls } from './WindowControls';

export function TitleBar({ mac }: { mac: boolean }) {
  const roots = useWorkspace((state) => state.roots);
  const visible = useLayout((state) => state.visible);
  return (
    <header className={`title-bar${mac ? ' mac' : ''}`} data-tauri-drag-region>
      <div className="title-start" data-tauri-drag-region>
        <div className="brand" data-tauri-drag-region>
          <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={18} height={18} />
          {mac && <span>kittycode</span>}
        </div>
        {/* macOS has its menu at the top of the screen. */}
        {!mac && <MenuBar />}
      </div>
      <button
        className="command-center"
        onClick={() => void executeCommand('workbench.action.quickOpen')}
      >
        <Search size={13} />
        <span>{roots.length ? workspaceName(roots) : 'Search files and commands'}</span>
      </button>
      <div className="title-end" data-tauri-drag-region>
        <div className="title-actions">
          <IconButton
            icon={Palette}
            label="Color theme"
            onClick={() => void executeCommand('workbench.action.selectTheme')}
          />
          <IconButton
            icon={PanelLeft}
            label="Toggle side bar"
            active={visible.sidebar}
            onClick={() => toggleContainer('sidebar')}
          />
          <IconButton
            icon={PanelBottom}
            label="Toggle panel"
            active={visible.panel}
            onClick={() => toggleContainer('panel')}
          />
        </div>
        {!mac && <WindowControls />}
      </div>
    </header>
  );
}

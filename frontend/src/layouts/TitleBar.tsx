import { getCurrentWindow } from '@tauri-apps/api/window';
import { PanelBottom, PanelLeft, Palette, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { executeCommand } from '../commands/registry';
import { IconButton } from '../components/IconButton';
import { TabBar } from '../editor/TabBar';
import { useTabs } from '../editor/tabs';
import { toggleContainer, useLayout } from '../state/layout';
import { useWorkspace, workspaceName } from '../state/workspace';
import { MenuBar } from './MenuBar';
import { WindowControls } from './WindowControls';

/** Full screen on macOS, where the window's buttons are away and need no room. */
function useFullScreen(mac: boolean): boolean {
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!mac) return;
    const window = getCurrentWindow();
    // macOS reports a new size after it has changed this, on the way in and on the way out.
    const update = () => void window.isFullscreen().then(setFull, () => {});
    update();
    const listening = window.onResized(update);
    return () => void listening.then((stop) => stop());
  }, [mac]);
  return full;
}

export function TitleBar({ mac }: { mac: boolean }) {
  const fullScreen = useFullScreen(mac);
  const roots = useWorkspace((state) => state.roots);
  const visible = useLayout((state) => state.visible);
  // A panel that fills the window covers the editor, and so its tabs.
  const covered = useLayout((state) => state.visible.panel && state.maximized);
  const group = useTabs((state) => (state.layout.type === 'group' ? state.layout.id : undefined));
  return (
    <header className={`title-bar${mac && !fullScreen ? ' mac' : ''}`} data-tauri-drag-region>
      <div className="brand" data-tauri-drag-region>
        <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={18} height={18} />
      </div>
      {/* macOS has its menu at the top of the screen. */}
      {!mac && <MenuBar />}
      <div className="title-tabs" data-tauri-drag-region>
        {group !== undefined && !covered && <TabBar groupId={group} inTitle />}
      </div>
      <button
        className="command-center"
        title="Search files and commands"
        aria-label="Search files and commands"
        onClick={() => void executeCommand('workbench.action.quickOpen')}
      >
        <Search size={13} />
        <span>{roots.length ? workspaceName(roots) : 'Search files and commands'}</span>
      </button>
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
    </header>
  );
}

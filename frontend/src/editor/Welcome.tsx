import { FilePlus2, FolderOpen, Keyboard, Palette, TerminalSquare } from 'lucide-react';
import { useEffect, useState } from 'react';
import { executeCommand } from '../commands/registry';
import { keybindingLabel } from '../commands/service';
import { api } from '../ipc';
import { basename, dirname } from '../lib/paths';
import { reportError } from '../state/ui';
import { setRoots } from '../state/workspace';

const ACTIONS = [
  { command: 'workbench.action.files.openFolder', label: 'Open folder', icon: FolderOpen },
  { command: 'workbench.action.files.newUntitledFile', label: 'New file', icon: FilePlus2 },
  { command: 'workbench.action.showCommands', label: 'All commands', icon: Keyboard },
  { command: 'workbench.action.terminal.toggleTerminal', label: 'Terminal', icon: TerminalSquare },
  { command: 'workbench.action.selectTheme', label: 'Choose a theme', icon: Palette },
];

export function Welcome() {
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    api.recentList().then(setRecent).catch(reportError);
  }, []);
  return (
    <div className="welcome">
      <div className="welcome-inner">
        <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={84} height={84} />
        <h1>purrsmith</h1>
        <p className="muted">Forge code. Purr a little.</p>
        <div className="welcome-columns">
          <section>
            <h2>Start</h2>
            {ACTIONS.map(({ command, label, icon: Icon }) => (
              <button
                key={command}
                className="welcome-row"
                onClick={() => void executeCommand(command)}
              >
                <Icon size={16} />
                <span>{label}</span>
                <kbd>{keybindingLabel(command)}</kbd>
              </button>
            ))}
          </section>
          <section>
            <h2>Recent</h2>
            {recent.length === 0 && <p className="muted">Folders you open appear here.</p>}
            {recent.slice(0, 7).map((path) => (
              <button key={path} className="welcome-row" onClick={() => void setRoots([path])}>
                <span>{basename(path)}</span>
                <span className="muted ellipsis">{dirname(path)}</span>
              </button>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}

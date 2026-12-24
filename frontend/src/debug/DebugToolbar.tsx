/** Execution controls floating over the editor while debugging. */
import {
  ArrowDownToDot,
  ArrowUpFromDot,
  Pause,
  Play,
  RotateCcw,
  Redo2,
  Square,
} from 'lucide-react';
import { executeCommand } from '../commands/registry';
import { keybindingLabel } from '../commands/service';
import { IconButton } from '../components/IconButton';
import { useDebug } from './store';

export function DebugToolbar() {
  const status = useDebug((s) => s.status);
  if (status === 'inactive') return null;
  const stopped = status === 'stopped';
  const button = (
    icon: typeof Play,
    label: string,
    command: string,
    disabled = false,
    className = '',
  ) => {
    const key = keybindingLabel(command);
    return (
      <IconButton
        icon={icon}
        label={key ? `${label} (${key})` : label}
        className={className}
        disabled={disabled}
        onClick={() => void executeCommand(command)}
      />
    );
  };
  return (
    <div className="debug-toolbar floating popup" role="toolbar">
      {stopped
        ? button(Play, 'Continue', 'workbench.action.debug.continue')
        : button(Pause, 'Pause', 'workbench.action.debug.pause', status !== 'running')}
      {button(Redo2, 'Step Over', 'workbench.action.debug.stepOver', !stopped)}
      {button(ArrowDownToDot, 'Step Into', 'workbench.action.debug.stepInto', !stopped)}
      {button(ArrowUpFromDot, 'Step Out', 'workbench.action.debug.stepOut', !stopped)}
      {button(RotateCcw, 'Restart', 'workbench.action.debug.restart', false, 'go')}
      {button(Square, 'Stop', 'workbench.action.debug.stop', false, 'stop')}
    </div>
  );
}

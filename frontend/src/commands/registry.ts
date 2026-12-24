/** The single list of everything the IDE can do; menus, palette, keys and buttons use it. */
import { create } from 'zustand';
import { reportError } from '../state/ui';

export interface Command {
  id: string;
  title: string;
  category?: string;
  run: (...args: unknown[]) => unknown;
  /** Hides the command from the palette when it cannot do anything. */
  enabled?: () => boolean;
  hidden?: boolean;
}

interface CommandState {
  commands: Record<string, Command>;
}

export const useCommands = create<CommandState>(() => ({ commands: {} }));

export function registerCommands(commands: Command[]): () => void {
  useCommands.setState((state) => ({
    commands: { ...state.commands, ...Object.fromEntries(commands.map((c) => [c.id, c])) },
  }));
  return () => {
    useCommands.setState((state) => {
      const next = { ...state.commands };
      for (const command of commands) delete next[command.id];
      return { commands: next };
    });
  };
}

export function getCommand(id: string): Command | undefined {
  return useCommands.getState().commands[id];
}

export function commandTitle(id: string): string {
  const command = getCommand(id);
  if (!command) return id;
  return command.category ? `${command.category}: ${command.title}` : command.title;
}

export async function executeCommand(id: string, ...args: unknown[]): Promise<void> {
  const command = getCommand(id);
  if (!command) {
    reportError(`Unknown command: ${id}`);
    return;
  }
  try {
    await command.run(...args);
  } catch (error) {
    reportError(error, command.title);
  }
}

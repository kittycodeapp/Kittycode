/** Registry of the views that can be placed in the side bar or the panel. */
import type { LucideIcon } from 'lucide-react';
import {
  Blocks,
  Bot,
  Bug,
  CircleAlert,
  Files,
  GitBranch,
  MessageSquareCode,
  ScrollText,
  Search,
  SquareTerminal,
} from 'lucide-react';
import type { ComponentType } from 'react';
import type { ViewId } from '../state/layout';

export interface ViewDefinition {
  title: string;
  icon: LucideIcon;
  component: ComponentType;
  /** Buttons shown in the view's header. */
  actions?: ComponentType;
}

export const VIEW_META: Record<ViewId, { title: string; icon: LucideIcon; command: string }> = {
  explorer: { title: 'Explorer', icon: Files, command: 'workbench.view.explorer' },
  search: { title: 'Search', icon: Search, command: 'workbench.view.search' },
  scm: { title: 'Source Control', icon: GitBranch, command: 'workbench.view.scm' },
  debug: { title: 'Run and Debug', icon: Bug, command: 'workbench.view.debug' },
  extensions: { title: 'Extensions', icon: Blocks, command: 'workbench.view.extensions' },
  agents: { title: 'AI Agents', icon: Bot, command: 'workbench.view.agents' },
  terminal: {
    title: 'Terminal',
    icon: SquareTerminal,
    command: 'workbench.action.terminal.toggleTerminal',
  },
  problems: { title: 'Problems', icon: CircleAlert, command: 'workbench.actions.view.problems' },
  output: {
    title: 'Output',
    icon: ScrollText,
    command: 'workbench.action.output.toggleOutput',
  },
  debugConsole: {
    title: 'Debug Console',
    icon: MessageSquareCode,
    command: 'workbench.debug.action.toggleRepl',
  },
};

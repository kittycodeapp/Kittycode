/** The views that can be shown in the side bar and the panel. */
import { AgentsActions, AgentsView } from '../agents/AgentsView';
import { DebugConsole, DebugConsoleActions } from '../debug/DebugConsole';
import { DebugActions, DebugView } from '../debug/DebugView';
import { ExplorerActions, Explorer } from '../explorer/Explorer';
import { ExtensionActions, ExtensionsView } from '../extensions/ExtensionsView';
import { GitActions, GitView } from '../git/GitView';
import { SearchView } from '../search/SearchView';
import { TerminalActions, TerminalView } from '../terminal/TerminalView';
import { ProblemsView } from './ProblemsView';
import { OutputActions, OutputView } from './OutputView';
import type { ViewId } from '../state/layout';
import type { ViewDefinition } from './views';
import { VIEW_META } from './views';

const view = (
  id: ViewId,
  component: ViewDefinition['component'],
  actions?: ViewDefinition['actions'],
): ViewDefinition => ({ ...VIEW_META[id], component, actions });

/** A view appears in the activity bar and the panel only once it is listed here. */
export const VIEWS: Partial<Record<ViewId, ViewDefinition>> = {
  explorer: view('explorer', Explorer, ExplorerActions),
  search: view('search', SearchView),
  scm: view('scm', GitView, GitActions),
  debug: view('debug', DebugView, DebugActions),
  debugConsole: view('debugConsole', DebugConsole, DebugConsoleActions),
  extensions: view('extensions', ExtensionsView, ExtensionActions),
  agents: view('agents', AgentsView, AgentsActions),
  terminal: view('terminal', TerminalView, TerminalActions),
  problems: view('problems', ProblemsView),
  output: view('output', OutputView, OutputActions),
};

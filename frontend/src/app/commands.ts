/** Registers every command of the workbench. Menus, keys, palette and buttons all run these. */
import { getVersion } from '@tauri-apps/api/app';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getAllWindows } from '@tauri-apps/api/window';
import { openUrl } from '@tauri-apps/plugin-opener';
import { registerCommands, type Command } from '../commands/registry';
import {
  closeActiveTab,
  closeAllTabs,
  newUntitled,
  openDiff,
  openFile,
  openFileDialog,
  openPage,
  reopenClosedTab,
  saveActive,
  saveAll,
} from '../editor/actions';
import { clipboardAction, type ClipboardAction } from '../editor/clipboard';
import { documentTitle, openDocument } from '../editor/documents';
import * as git from '../git/actions';
import { refreshGit } from '../git/store';
import { focusSearch } from '../search/store';
import { activeEditor } from '../editor/instances';
import { activeTab, activateTab, groupOrder, splitGroup, useTabs } from '../editor/tabs';
import { toggleBreakpointAtCursor } from '../debug/editor';
import {
  clearConsole,
  control,
  editConfigurations,
  removeAllBreakpoints,
  restartDebugging,
  startDebugging,
  stopDebugging,
  useDebug,
} from '../debug/store';
import { installFromFolder } from '../extensions/store';
import { api } from '../ipc';
import { editTasks, pickAndRunTask, runGroup } from '../tasks/run';
import { restartLanguageServers } from '../lsp/manager';
import { basename, dirname } from '../lib/paths';
import { updateSetting, updateSettings, setting } from '../settings/store';
import { showView, toggleContainer, toggleView, isViewVisible } from '../state/layout';
import { showChannel } from '../state/output';
import {
  choose,
  closePalette,
  confirm,
  notify,
  openPalette,
  quickPick,
  reportError,
} from '../state/ui';
import {
  addFolderDialog,
  openFolderDialog,
  setRoots,
  setTrust,
  requestTrust,
  useWorkspace,
} from '../state/workspace';
import { applyTheme, liquidOptions } from '../themes/apply';
import { LIQUID_COLORS, LIQUID_GLASS } from '../themes/liquidGlass';
import { useThemes } from '../themes/registry';
import {
  activeSession,
  closeSession,
  copySelection,
  newTerminal,
  pasteClipboard,
  useTerminals,
} from '../terminal/store';
import { checkForUpdates } from '../update';

const command = (
  id: string,
  category: string,
  title: string,
  run: Command['run'],
  extra: Partial<Command> = {},
): Command => ({ id, category, title, run, ...extra });

/** Commands that Monaco implements; they act on the active editor. */
const EDITOR_COMMANDS: [id: string, title: string][] = [
  ['undo', 'Undo'],
  ['redo', 'Redo'],
  ['actions.find', 'Find'],
  ['editor.action.startFindReplaceAction', 'Replace'],
  ['editor.action.commentLine', 'Toggle Line Comment'],
  ['editor.action.blockComment', 'Toggle Block Comment'],
  ['editor.action.addSelectionToNextFindMatch', 'Add Selection to Next Find Match'],
  ['editor.action.selectHighlights', 'Select All Occurrences'],
  ['expandLineSelection', 'Select Line'],
  ['editor.action.deleteLines', 'Delete Line'],
  ['editor.action.moveLinesUpAction', 'Move Line Up'],
  ['editor.action.moveLinesDownAction', 'Move Line Down'],
  ['editor.action.copyLinesUpAction', 'Copy Line Up'],
  ['editor.action.copyLinesDownAction', 'Copy Line Down'],
  ['editor.action.insertCursorAbove', 'Add Cursor Above'],
  ['editor.action.insertCursorBelow', 'Add Cursor Below'],
  ['editor.action.insertLineAfter', 'Insert Line Below'],
  ['editor.action.insertLineBefore', 'Insert Line Above'],
  ['editor.action.indentLines', 'Indent Line'],
  ['editor.action.outdentLines', 'Outdent Line'],
  ['editor.action.formatDocument', 'Format Document'],
  ['editor.action.triggerSuggest', 'Trigger Suggestions'],
  ['editor.action.triggerParameterHints', 'Parameter Hints'],
  ['editor.action.quickFix', 'Quick Fix'],
  ['editor.action.showHover', 'Show Hover'],
  ['editor.action.revealDefinition', 'Go to Definition'],
  ['editor.action.peekDefinition', 'Peek Definition'],
  ['editor.action.goToReferences', 'Go to References'],
  ['editor.action.rename', 'Rename Symbol'],
  ['editor.action.quickOutline', 'Go to Symbol in File'],
  ['editor.action.marker.next', 'Next Problem'],
  ['editor.action.marker.prev', 'Previous Problem'],
  ['editor.fold', 'Fold'],
  ['editor.unfold', 'Unfold'],
  ['editor.foldAll', 'Fold All'],
  ['editor.unfoldAll', 'Unfold All'],
];

const CLIPBOARD_COMMANDS: [id: string, title: string, action: ClipboardAction][] = [
  ['editor.action.clipboardCutAction', 'Cut', 'cut'],
  ['editor.action.clipboardCopyAction', 'Copy', 'copy'],
  ['editor.action.clipboardPasteAction', 'Paste', 'paste'],
  ['editor.action.selectAll', 'Select All', 'selectAll'],
];

const REPOSITORY = 'https://github.com/kittycodeapp/Kittycode';

async function about() {
  await choose('KittyCode', `Version ${await getVersion()}. A cozy, open source IDE.`, [
    { id: 'ok', label: 'OK', primary: true },
  ]);
}

function runInEditor(id: string) {
  const editor = activeEditor();
  if (!editor) return;
  editor.focus();
  editor.trigger('command', id, null);
}

function focusGroup(index: number) {
  const { layout, groups } = useTabs.getState();
  const id = groupOrder(layout)[index];
  const tab = id ? groups[id]?.active : null;
  if (id && tab) activateTab(id, tab);
  requestAnimationFrame(() => activeEditor()?.focus());
}

function cycleTab(step: number) {
  const { activeGroup, groups } = useTabs.getState();
  const group = groups[activeGroup];
  if (!group?.tabs.length) return;
  const at = group.tabs.findIndex((t) => t.id === group.active);
  activateTab(group.id, group.tabs[(at + step + group.tabs.length) % group.tabs.length]!.id);
}

async function zoom(change: number | null) {
  const current = Number(localStorage.getItem('kittycode.zoom') ?? 1);
  const next = change === null ? 1 : Math.min(2, Math.max(0.6, current + change));
  localStorage.setItem('kittycode.zoom', String(next));
  await getCurrentWebview().setZoom(next);
}

async function selectTheme() {
  const before = setting.string('workbench.colorTheme');
  const picked = await quickPick(
    'Select a color theme (arrow keys preview)',
    useThemes.getState().themes.map((t) => ({ id: t.id, label: t.name, detail: t.description })),
    { preview: applyTheme, selected: before },
  );
  if (picked === LIQUID_GLASS) await selectGlass();
  else if (picked) await updateSetting('workbench.colorTheme', picked);
  // Whatever was only previewed goes away again.
  applyTheme(setting.string('workbench.colorTheme'));
}

const STRENGTHS = [
  { id: '25', label: 'Subtle', detail: 'Almost solid' },
  { id: '50', label: 'Medium' },
  { id: '75', label: 'Strong' },
  { id: '100', label: 'Full', detail: 'As clear as it gets' },
];

/** Color, then strength. Nothing is saved unless both are chosen. */
async function selectGlass() {
  const options = liquidOptions();
  const color = await quickPick(
    'Liquid Glass: choose a color (arrow keys preview)',
    LIQUID_COLORS.map((c) => ({ id: c.id, label: c.name })),
    {
      preview: (id) => applyTheme(LIQUID_GLASS, { ...options, color: id }),
      selected: options.color,
    },
  );
  if (!color) return;
  const nearest = Math.min(4, Math.max(1, Math.round(options.strength / 25))) * 25;
  const strength = await quickPick('Liquid Glass: choose the strength', STRENGTHS, {
    preview: (id) => applyTheme(LIQUID_GLASS, { color, strength: Number(id) }),
    selected: String(nearest),
  });
  if (!strength) return;
  await updateSettings({
    'workbench.colorTheme': LIQUID_GLASS,
    'workbench.liquidGlass.color': color,
    'workbench.liquidGlass.strength': Number(strength),
  });
}

async function openRecent() {
  const recent = await api.recentList();
  const picked = await quickPick(
    'Open a recent folder',
    recent.map((path) => ({ id: path, label: basename(path), detail: dirname(path) })),
  );
  if (picked) await setRoots([picked]);
}

async function fileHistory(path?: unknown) {
  const target = typeof path === 'string' ? path : activeTab()?.path;
  if (!target) return notify('Open a file first.');
  const entries = await api.historyList(target);
  if (!entries.length) return notify('No saved versions of this file yet.');
  const picked = await quickPick(
    `Versions of ${basename(target)}`,
    entries.map((entry) => ({
      id: String(entry.id),
      label: new Date(entry.savedAt * 1000).toLocaleString(),
      detail: `${entry.size} bytes`,
    })),
  );
  if (!picked) return;
  const content = await api.historyContent(Number(picked));
  if (content === null) return;
  const doc = await openDocument(target);
  openDiff(
    `history:${picked}`,
    `${documentTitle(doc)} (earlier ↔ current)`,
    { original: content, modifiedKey: doc.key, language: doc.model.getLanguageId() },
    target,
  );
}

/** Closes all windows one by one, so that each can ask about its unsaved files. */
async function quit() {
  for (const window of await getAllWindows()) await window.close();
}

// The palette only offers what can be done right now.
const whilePaused = { enabled: () => useDebug.getState().status === 'stopped' };
const whileDebugging = { enabled: () => useDebug.getState().status !== 'inactive' };

export function registerWorkbenchCommands(): void {
  const View = 'View';
  const File = 'File';
  const Terminal = 'Terminal';
  registerCommands([
    command('workbench.action.showCommands', View, 'Show All Commands', () => openPalette('>'), {
      hidden: true,
    }),
    command('workbench.action.quickOpen', 'Go', 'Go to File…', () => openPalette('')),
    command('editor.action.gotoLine', 'Go', 'Go to Line…', () => openPalette(':')),
    command('workbench.action.openSettings', 'Preferences', 'Open Settings', () =>
      openPage('settings'),
    ),
    command('workbench.action.openGlobalKeybindings', 'Preferences', 'Keyboard Shortcuts', () =>
      openPage('keybindings'),
    ),
    command('workbench.action.selectTheme', 'Preferences', 'Color Theme…', selectTheme),
    command('workbench.action.toggleSidebarVisibility', View, 'Toggle Side Bar', () =>
      toggleContainer('sidebar'),
    ),
    command('workbench.action.togglePanel', View, 'Toggle Panel', () => toggleContainer('panel')),
    command('workbench.view.explorer', View, 'Show Explorer', () => showView('explorer')),
    command('workbench.view.search', View, 'Search in Files', () => focusSearch()),
    command('workbench.action.replaceInFiles', View, 'Replace in Files', () => focusSearch(true)),
    command('workbench.view.scm', View, 'Show Source Control', () => showView('scm')),
    command('kittycode.restartLanguageServers', 'Language', 'Restart Language Servers', () =>
      restartLanguageServers(),
    ),
    command('git.checkout', 'Git', 'Switch Branch…', git.checkout),
    command('git.createBranch', 'Git', 'Create Branch…', git.createBranch),
    command('git.merge', 'Git', 'Merge Branch…', git.merge),
    command('git.abortMerge', 'Git', 'Abort Merge', git.abortMerge),
    command('git.fetch', 'Git', 'Fetch', git.fetch),
    command('git.pull', 'Git', 'Pull', git.pull),
    command('git.push', 'Git', 'Push', git.push),
    command('git.init', 'Git', 'Initialize Repository', git.init),
    command('git.refresh', 'Git', 'Refresh', refreshGit),
    command('git.toggleBlame', 'Git', 'Toggle Inline Blame', () =>
      updateSetting('git.blame', !setting.boolean('git.blame')),
    ),
    command('workbench.actions.view.problems', View, 'Show Problems', () => showView('problems')),
    command('workbench.view.debug', View, 'Show Run and Debug', () => showView('debug')),
    command('workbench.view.extensions', View, 'Show Extensions', () => showView('extensions')),
    command('workbench.action.tasks.runTask', 'Tasks', 'Run Task…', () => pickAndRunTask()),
    command('workbench.action.tasks.build', 'Tasks', 'Run Build Task', () => runGroup('build')),
    command('workbench.action.tasks.test', 'Tasks', 'Run Test Task', () => runGroup('test')),
    command('workbench.action.tasks.configureTaskRunner', 'Tasks', 'Configure Tasks', () =>
      editTasks(),
    ),
    command(
      'workbench.extensions.action.installFromFolder',
      'Extensions',
      'Install from Folder…',
      () => installFromFolder(),
    ),
    command('workbench.debug.action.toggleRepl', View, 'Show Debug Console', () =>
      showView('debugConsole'),
    ),
    command('workbench.action.debug.start', 'Debug', 'Start Debugging', () => startDebugging(), {
      enabled: () => useDebug.getState().status === 'inactive',
    }),
    command(
      'workbench.action.debug.continue',
      'Debug',
      'Continue',
      () => control('continue'),
      whilePaused,
    ),
    command('workbench.action.debug.pause', 'Debug', 'Pause', () => control('pause'), {
      enabled: () => useDebug.getState().status === 'running',
    }),
    command(
      'workbench.action.debug.stepOver',
      'Debug',
      'Step Over',
      () => control('stepOver'),
      whilePaused,
    ),
    command(
      'workbench.action.debug.stepInto',
      'Debug',
      'Step Into',
      () => control('stepInto'),
      whilePaused,
    ),
    command(
      'workbench.action.debug.stepOut',
      'Debug',
      'Step Out',
      () => control('stepOut'),
      whilePaused,
    ),
    command(
      'workbench.action.debug.restart',
      'Debug',
      'Restart Debugging',
      () => restartDebugging(),
      whileDebugging,
    ),
    command(
      'workbench.action.debug.stop',
      'Debug',
      'Stop Debugging',
      () => stopDebugging(),
      whileDebugging,
    ),
    command('editor.debug.action.toggleBreakpoint', 'Debug', 'Toggle Breakpoint', () =>
      toggleBreakpointAtCursor(),
    ),
    command(
      'workbench.debug.viewlet.action.removeAllBreakpoints',
      'Debug',
      'Remove All Breakpoints',
      () => removeAllBreakpoints(),
    ),
    command('workbench.action.debug.configure', 'Debug', 'Open launch.json', () =>
      editConfigurations(),
    ),
    command('workbench.debug.panel.action.clearReplAction', 'Debug', 'Clear Debug Console', () =>
      clearConsole(),
    ),
    command('workbench.action.output.toggleOutput', View, 'Show Output', () => {
      if (isViewVisible('output')) toggleContainer('panel', false);
      else showView('output');
      showChannel('KittyCode');
    }),
    command('workbench.action.zoomIn', View, 'Zoom In', () => zoom(0.1)),
    command('workbench.action.zoomOut', View, 'Zoom Out', () => zoom(-0.1)),
    command('workbench.action.zoomReset', View, 'Reset Zoom', () => zoom(null)),
    command('workbench.action.newWindow', 'Window', 'New Window', () => api.windowNew()),
    command('workbench.action.quit', 'Window', 'Quit KittyCode', quit),
    command('workbench.action.files.newUntitledFile', File, 'New File', newUntitled),
    command('workbench.action.files.openFile', File, 'Open File…', openFileDialog),
    command('workbench.action.files.openFolder', File, 'Open Folder…', openFolderDialog),
    command('workbench.action.addRootFolder', File, 'Add Folder to Workspace…', addFolderDialog),
    command('workbench.action.openRecent', File, 'Open Recent…', openRecent),
    command('workbench.action.files.save', File, 'Save', () => saveActive()),
    command('workbench.action.files.saveAs', File, 'Save As…', () => saveActive(true)),
    command('workbench.action.files.saveAll', File, 'Save All', saveAll),
    command('workbench.action.closeFolder', File, 'Close Folder', () => setRoots([])),
    command('kittycode.fileHistory', File, 'Show File History…', fileHistory),
    command('kittycode.openPath', File, 'Open Path', (path) => openFile(String(path)), {
      hidden: true,
    }),
    command('kittycode.welcome', 'Help', 'Welcome', () => openPage('welcome')),
    command('kittycode.trustWorkspace', 'Workspace', 'Trust This Folder…', async () => {
      if (!useWorkspace.getState().roots.length) return notify('Open a folder first.');
      await requestTrust();
    }),
    command('kittycode.untrustWorkspace', 'Workspace', 'Stop Trusting This Folder', async () => {
      const ok = await confirm(
        'Stop trusting this folder?',
        'Language servers, debuggers and tasks are stopped.',
        'Restrict',
      );
      if (ok) await setTrust(false);
    }),
    command('workbench.action.closeActiveEditor', View, 'Close Editor', () => {
      closePalette();
      return closeActiveTab();
    }),
    command('workbench.action.reopenClosedEditor', View, 'Reopen Closed Editor', reopenClosedTab),
    command('workbench.action.closeAllEditors', View, 'Close All Editors', closeAllTabs),
    command('workbench.action.splitEditor', View, 'Split Editor Right', () => splitGroup('row')),
    command('workbench.action.splitEditorDown', View, 'Split Editor Down', () =>
      splitGroup('column'),
    ),
    command('workbench.action.focusFirstEditorGroup', View, 'Focus First Editor Group', () =>
      focusGroup(0),
    ),
    command('workbench.action.focusSecondEditorGroup', View, 'Focus Second Editor Group', () =>
      focusGroup(1),
    ),
    command('workbench.action.focusThirdEditorGroup', View, 'Focus Third Editor Group', () =>
      focusGroup(2),
    ),
    command('workbench.action.nextEditor', View, 'Next Editor', () => cycleTab(1)),
    command('workbench.action.previousEditor', View, 'Previous Editor', () => cycleTab(-1)),
    command('editor.action.toggleWordWrap', View, 'Toggle Word Wrap', () =>
      updateSetting('editor.wordWrap', setting.string('editor.wordWrap') === 'off' ? 'on' : 'off'),
    ),
    ...EDITOR_COMMANDS.map(([id, title]) => command(id, 'Editor', title, () => runInEditor(id))),
    command('workbench.action.terminal.toggleTerminal', Terminal, 'Toggle Terminal', async () => {
      if (isViewVisible('terminal') && activeSession()?.term.textarea === document.activeElement)
        return toggleView('terminal');
      showView('terminal');
      requestAnimationFrame(() => activeSession()?.term.focus());
    }),
    command('workbench.action.terminal.new', Terminal, 'New Terminal', () => newTerminal()),
    command('workbench.action.terminal.split', Terminal, 'Split Terminal', () =>
      newTerminal({ split: true }),
    ),
    command('workbench.action.terminal.kill', Terminal, 'Kill Terminal', () => {
      const id = useTerminals.getState().activeSession;
      if (id) closeSession(id);
    }),
    command('workbench.action.terminal.find', Terminal, 'Find in Terminal', () =>
      useTerminals.setState({ finding: true }),
    ),
    ...CLIPBOARD_COMMANDS.map(([id, title, action]) =>
      // For the menu bar: the keys do this by themselves.
      command(id, 'Edit', title, () => clipboardAction(action), { hidden: true }),
    ),
    command('workbench.action.openDocumentationUrl', 'Help', 'Documentation', () =>
      openUrl(`${REPOSITORY}#readme`),
    ),
    command('workbench.action.openIssueReporter', 'Help', 'Report an Issue', () =>
      openUrl(`${REPOSITORY}/issues`),
    ),
    command('workbench.action.showAboutDialog', 'Help', 'About KittyCode', about),
    command('kittycode.checkForUpdates', 'Help', 'Check for Updates…', () =>
      checkForUpdates('asked'),
    ),
    command('workbench.action.terminal.copy', Terminal, 'Copy Selection', copySelection),
    command('workbench.action.terminal.paste', Terminal, 'Paste', () =>
      pasteClipboard().catch(reportError),
    ),
  ]);
}

/** Default key bindings, following VS Code on macOS. */
import type { Binding, When } from './keybindings';

type Row = [key: string, command: string, when?: When];

const ROWS: Row[] = [
  // Workbench
  ['mod+shift+p', 'workbench.action.showCommands'],
  ['f1', 'workbench.action.showCommands'],
  ['mod+p', 'workbench.action.quickOpen'],
  ['mod+,', 'workbench.action.openSettings'],
  ['mod+k mod+s', 'workbench.action.openGlobalKeybindings'],
  ['mod+k mod+t', 'workbench.action.selectTheme'],
  ['mod+b', 'workbench.action.toggleSidebarVisibility'],
  ['mod+j', 'workbench.action.togglePanel'],
  ['mod+shift+e', 'workbench.view.explorer'],
  ['mod+shift+f', 'workbench.view.search'],
  ['mod+shift+h', 'workbench.action.replaceInFiles'],
  ['ctrl+shift+g', 'workbench.view.scm'],
  ['mod+shift+d', 'workbench.view.debug'],
  ['mod+shift+x', 'workbench.view.extensions'],
  ['mod+shift+m', 'workbench.actions.view.problems'],
  ['mod+shift+u', 'workbench.action.output.toggleOutput'],
  ['mod+shift+y', 'workbench.debug.action.toggleRepl'],
  ['mod+shift+n', 'workbench.action.newWindow'],
  ['mod+=', 'workbench.action.zoomIn'],
  ['mod+-', 'workbench.action.zoomOut'],
  ['mod+0', 'workbench.action.zoomReset'],
  ['mod+q', 'workbench.action.quit'],
  // Files and editors
  ['mod+n', 'workbench.action.files.newUntitledFile'],
  ['mod+o', 'workbench.action.files.openFile'],
  ['mod+k mod+o', 'workbench.action.files.openFolder'],
  ['ctrl+r', 'workbench.action.openRecent'],
  ['mod+s', 'workbench.action.files.save'],
  ['mod+shift+s', 'workbench.action.files.saveAs'],
  ['mod+k s', 'workbench.action.files.saveAll'],
  ['mod+w', 'workbench.action.closeActiveEditor'],
  ['mod+shift+t', 'workbench.action.reopenClosedEditor'],
  ['mod+k mod+w', 'workbench.action.closeAllEditors'],
  ['mod+k f', 'workbench.action.closeFolder'],
  ['mod+\\', 'workbench.action.splitEditor'],
  ['mod+k mod+\\', 'workbench.action.splitEditorDown'],
  ['mod+1', 'workbench.action.focusFirstEditorGroup'],
  ['mod+2', 'workbench.action.focusSecondEditorGroup'],
  ['mod+3', 'workbench.action.focusThirdEditorGroup'],
  ['ctrl+tab', 'workbench.action.nextEditor'],
  ['ctrl+shift+tab', 'workbench.action.previousEditor'],
  ['mod+alt+right', 'workbench.action.nextEditor'],
  ['mod+alt+left', 'workbench.action.previousEditor'],
  // Editing
  ['mod+z', 'undo', 'editor'],
  ['mod+shift+z', 'redo', 'editor'],
  ['mod+f', 'actions.find', 'editor'],
  ['mod+h', 'editor.action.startFindReplaceAction', 'editor'],
  ['mod+alt+f', 'editor.action.startFindReplaceAction', 'editor'],
  ['mod+/', 'editor.action.commentLine', 'editor'],
  ['shift+alt+a', 'editor.action.blockComment', 'editor'],
  ['mod+d', 'editor.action.addSelectionToNextFindMatch', 'editor'],
  ['mod+shift+l', 'editor.action.selectHighlights', 'editor'],
  ['mod+l', 'expandLineSelection', 'editor'],
  ['mod+shift+k', 'editor.action.deleteLines', 'editor'],
  ['alt+up', 'editor.action.moveLinesUpAction', 'editor'],
  ['alt+down', 'editor.action.moveLinesDownAction', 'editor'],
  ['shift+alt+up', 'editor.action.copyLinesUpAction', 'editor'],
  ['shift+alt+down', 'editor.action.copyLinesDownAction', 'editor'],
  ['mod+alt+up', 'editor.action.insertCursorAbove', 'editor'],
  ['mod+alt+down', 'editor.action.insertCursorBelow', 'editor'],
  ['mod+enter', 'editor.action.insertLineAfter', 'editor'],
  ['mod+shift+enter', 'editor.action.insertLineBefore', 'editor'],
  ['mod+]', 'editor.action.indentLines', 'editor'],
  ['mod+[', 'editor.action.outdentLines', 'editor'],
  ['shift+alt+f', 'editor.action.formatDocument', 'editor'],
  ['ctrl+space', 'editor.action.triggerSuggest', 'editor'],
  ['mod+shift+space', 'editor.action.triggerParameterHints', 'editor'],
  ['mod+.', 'editor.action.quickFix', 'editor'],
  ['mod+k mod+i', 'editor.action.showHover', 'editor'],
  ['f12', 'editor.action.revealDefinition', 'editor'],
  ['alt+f12', 'editor.action.peekDefinition', 'editor'],
  ['shift+f12', 'editor.action.goToReferences', 'editor'],
  ['f2', 'editor.action.rename', 'editor'],
  ['ctrl+g', 'editor.action.gotoLine'],
  ['mod+shift+o', 'editor.action.quickOutline'],
  ['f8', 'editor.action.marker.next', 'editor'],
  ['shift+f8', 'editor.action.marker.prev', 'editor'],
  ['mod+alt+[', 'editor.fold', 'editor'],
  ['mod+alt+]', 'editor.unfold', 'editor'],
  ['mod+k mod+0', 'editor.foldAll', 'editor'],
  ['mod+k mod+j', 'editor.unfoldAll', 'editor'],
  ['alt+z', 'editor.action.toggleWordWrap'],
  // Terminal
  ['ctrl+`', 'workbench.action.terminal.toggleTerminal'],
  ['ctrl+shift+`', 'workbench.action.terminal.new'],
  ['mod+\\', 'workbench.action.terminal.split', 'terminal'],
  ['mod+f', 'workbench.action.terminal.find', 'terminal'],
  // Debugging and tasks
  ['f5', 'workbench.action.debug.start', 'notDebugging'],
  ['f5', 'workbench.action.debug.continue', 'debugging'],
  ['shift+f5', 'workbench.action.debug.stop', 'debugging'],
  ['mod+shift+f5', 'workbench.action.debug.restart', 'debugging'],
  ['f6', 'workbench.action.debug.pause', 'debugging'],
  ['f10', 'workbench.action.debug.stepOver', 'debugging'],
  ['f11', 'workbench.action.debug.stepInto', 'debugging'],
  ['shift+f11', 'workbench.action.debug.stepOut', 'debugging'],
  ['f9', 'editor.debug.action.toggleBreakpoint', 'editor'],
  ['mod+shift+b', 'workbench.action.tasks.build'],
];

export const DEFAULT_BINDINGS: Binding[] = ROWS.map(([key, command, when]) => ({
  key,
  command,
  ...(when ? { when } : {}),
}));

/** Copy and paste in the terminal need their own keys where Ctrl+C belongs to the shell. */
export const NON_MAC_TERMINAL_BINDINGS: Binding[] = [
  { key: 'ctrl+shift+c', command: 'workbench.action.terminal.copy', when: 'terminal' },
  { key: 'ctrl+shift+v', command: 'workbench.action.terminal.paste', when: 'terminal' },
];

export const MAC_TERMINAL_BINDINGS: Binding[] = [
  { key: 'meta+c', command: 'workbench.action.terminal.copy', when: 'terminal' },
  { key: 'meta+v', command: 'workbench.action.terminal.paste', when: 'terminal' },
];

/**
 * Outside macOS, Ctrl combinations belong to the shell while the terminal is focused; only
 * these commands are still handled by the IDE there.
 */
/**
 * Commands of the terminal panel. A terminal elsewhere, the AI view's, has no find bar and nothing
 * to split, so their keys belong to the program in it.
 */
export const PANEL_TERMINAL_COMMANDS = [
  'workbench.action.terminal.find',
  'workbench.action.terminal.split',
];

export const TERMINAL_PASSTHROUGH = [
  'workbench.action.showCommands',
  'workbench.action.togglePanel',
  'workbench.action.newWindow',
  'workbench.action.nextEditor',
  'workbench.action.previousEditor',
  'workbench.action.tasks.build',
];

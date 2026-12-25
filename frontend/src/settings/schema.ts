import { create } from 'zustand';
import { FILE_ICON_STYLES, FOLDER_ICON_STYLES } from '../components/iconStyles';
import { DEFAULT_GLASS, LIQUID_COLORS } from '../themes/liquidGlass';

/** Every setting the IDE has. The settings screen is generated from this list. */
export const CATEGORIES = [
  'Appearance',
  'Themes',
  'Editor',
  'Terminal',
  'Debugger',
  'Keyboard Shortcuts',
  'Files',
  'Git',
  'Extensions',
  'Language Servers',
  'Privacy',
  'Performance',
  'Advanced',
] as const;
export type Category = (typeof CATEGORIES)[number];

export type SettingValue = boolean | number | string | string[];

export interface SettingDefinition {
  key: string;
  category: Category;
  title: string;
  description?: string;
  default: SettingValue;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
}

const options = (...values: string[]) => values.map((value) => ({ value, label: value }));

function define(
  category: Category,
  key: string,
  title: string,
  fallback: SettingValue,
  extra: Partial<SettingDefinition> = {},
): SettingDefinition {
  return { category, key, title, default: fallback, ...extra };
}

const MONO = "'JetBrains Mono Variable', Menlo, monospace";

/** KittyCode's application at Discord. An application ID is public, not a secret. */
const DISCORD_APPLICATION = '1585844123292663902';

export const SERVER_IDS = [
  'rust-analyzer',
  'typescript',
  'python',
  'clangd',
  'gopls',
  'html',
  'css',
  'json',
  'yaml',
  'toml',
  'markdown',
];

export const SETTINGS: SettingDefinition[] = [
  define('Appearance', 'workbench.sideBarPosition', 'Side bar position', 'left', {
    options: options('left', 'right'),
  }),
  define('Appearance', 'workbench.panelPosition', 'Panel position', 'bottom', {
    options: options('bottom', 'right'),
  }),
  define('Appearance', 'workbench.uiFontSize', 'Interface font size', 13, { min: 11, max: 18 }),
  define('Appearance', 'workbench.glassEffects', 'Glass effects', true, {
    description: 'Translucent blur behind menus and popups.',
  }),
  define('Appearance', 'workbench.animations', 'Animations', true),
  define('Appearance', 'workbench.breadcrumbs', 'Show breadcrumbs', true),
  define('Appearance', 'workbench.statusBar', 'Show status bar', true),
  define('Themes', 'workbench.colorTheme', 'Color theme', 'glass-pink'),
  define('Themes', 'workbench.liquidGlass.color', 'Liquid Glass color', DEFAULT_GLASS.color, {
    options: LIQUID_COLORS.map((c) => ({ value: c.id, label: c.name })),
  }),
  define(
    'Themes',
    'workbench.liquidGlass.strength',
    'Liquid Glass strength',
    DEFAULT_GLASS.strength,
    {
      min: 0,
      max: 100,
      step: 5,
    },
  ),
  define('Themes', 'workbench.fileIcons', 'File icons', FILE_ICON_STYLES[0]!.value, {
    options: FILE_ICON_STYLES,
  }),
  define('Themes', 'workbench.folderIcons', 'Folder icons', FOLDER_ICON_STYLES[0]!.value, {
    options: FOLDER_ICON_STYLES,
  }),
  define('Editor', 'editor.fontFamily', 'Font family', MONO),
  define('Editor', 'editor.fontSize', 'Font size', 13.5, { min: 8, max: 32, step: 0.5 }),
  define('Editor', 'editor.fontLigatures', 'Font ligatures', true),
  define('Editor', 'editor.tabSize', 'Tab size', 4, { min: 1, max: 16 }),
  define('Editor', 'editor.insertSpaces', 'Indent with spaces', true),
  define('Editor', 'editor.detectIndentation', 'Detect indentation from file', true),
  define('Editor', 'editor.wordWrap', 'Word wrap', 'off', { options: options('off', 'on') }),
  define('Editor', 'editor.minimap', 'Minimap', false),
  define('Editor', 'editor.lineNumbers', 'Line numbers', 'on', {
    options: options('on', 'off', 'relative'),
  }),
  define('Editor', 'editor.renderWhitespace', 'Render whitespace', 'selection', {
    options: options('none', 'boundary', 'selection', 'all'),
  }),
  define('Editor', 'editor.bracketPairColorization', 'Colored bracket pairs', true),
  define('Editor', 'editor.autoClosingBrackets', 'Auto closing brackets', true),
  define('Editor', 'editor.stickyScroll', 'Sticky scroll', true),
  define('Editor', 'editor.smoothCaret', 'Smooth caret animation', true),
  define('Editor', 'editor.formatOnSave', 'Format on save', false),
  define('Terminal', 'terminal.shell', 'Shell', '', {
    description: 'Path of the shell to run. Empty uses your login shell.',
  }),
  define('Terminal', 'terminal.fontFamily', 'Font family', MONO),
  define('Terminal', 'terminal.fontSize', 'Font size', 13, { min: 8, max: 28 }),
  define('Terminal', 'terminal.scrollback', 'Scrollback lines', 5000, { min: 100, max: 100000 }),
  define('Terminal', 'terminal.cursorStyle', 'Cursor style', 'bar', {
    options: options('bar', 'block', 'underline'),
  }),
  define('Terminal', 'terminal.cursorBlink', 'Blinking cursor', true),
  define('Terminal', 'terminal.copyOnSelection', 'Copy on selection', false),
  define('Debugger', 'debug.stopOnEntry', 'Stop on entry', false),
  define('Debugger', 'debug.breakOnUncaught', 'Break on uncaught exceptions', true),
  define('Debugger', 'debug.openViewOnStart', 'Open debug view on start', true),
  define('Files', 'files.autoSave', 'Auto save', 'off', {
    options: options('off', 'afterDelay', 'onFocusChange'),
  }),
  define('Files', 'files.autoSaveDelay', 'Auto save delay (ms)', 1000, { min: 200, max: 60000 }),
  define('Files', 'files.trimTrailingWhitespace', 'Trim trailing whitespace on save', false),
  define('Files', 'files.insertFinalNewline', 'Insert final newline on save', false),
  define('Files', 'files.confirmDelete', 'Confirm before moving to trash', true),
  define('Git', 'git.enabled', 'Git integration', true),
  define('Git', 'git.confirmDiscard', 'Confirm before discarding changes', true),
  define('Git', 'git.blame', 'Inline blame for the current line', false),
  define('Git', 'git.gutter', 'Change markers in the editor gutter', true),
  define('Extensions', 'extensions.enabled', 'Load extensions', true),
  define('Language Servers', 'lsp.enabled', 'Use language servers', true, {
    description: 'Language servers only start in trusted folders.',
  }),
  ...SERVER_IDS.map((id) =>
    define('Language Servers', `lsp.path.${id}`, `${id}: executable`, '', {
      description: 'Leave empty to find it on PATH.',
    }),
  ),
  define('Privacy', 'privacy.localHistory', 'Keep local file history', true, {
    description: 'Stored on this computer only. KittyCode has no telemetry.',
  }),
  define('Privacy', 'privacy.checkForUpdates', 'Check for updates automatically', true, {
    description:
      'Asks update.kittycode.dev for the newest version, at start and every few hours. Nothing about you or your files is sent.',
  }),
  define('Privacy', 'privacy.discordPresence', 'Show activity in Discord', true, {
    description:
      'While KittyCode is open, your Discord profile shows the folder and file names, the line you are on, the number of errors and the language. Needs the Discord desktop app.',
  }),
  define('Privacy', 'privacy.discordFolderName', 'Include the folder name in Discord', true),
  define('Privacy', 'privacy.discordFileName', 'Include the file name in Discord', true),
  define('Privacy', 'privacy.discordErrorCount', 'Include the number of errors in Discord', true),
  define('Privacy', 'privacy.discordApplicationId', 'Discord application ID', DISCORD_APPLICATION, {
    description:
      'The application at Discord whose name your profile shows. Empty keeps the activity off.',
  }),
  define('Performance', 'search.maxResults', 'Maximum search results', 5000, {
    min: 100,
    max: 50000,
  }),
  define('Performance', 'search.exclude', 'Excluded from search', [], {
    description: 'One glob per line. Ignore files are always respected.',
  }),
  define('Performance', 'editor.largeFileThreshold', 'Large file threshold (KB)', 2048, {
    description: 'Above this size, expensive editor features are switched off.',
    min: 128,
    max: 20480,
  }),
  define('Advanced', 'advanced.logProtocol', 'Log language server and debugger messages', false),
];

export const DEFINITIONS = new Map(SETTINGS.map((setting) => [setting.key, setting]));

/** The settings of the enabled extensions, shown after the built in ones. */
export const useExtensionSettings = create<{ definitions: SettingDefinition[] }>(() => ({
  definitions: [],
}));

/** Replaces the extensions' settings. A key that is already taken is left out. */
export function setExtensionSettings(candidates: SettingDefinition[]): void {
  for (const { key } of useExtensionSettings.getState().definitions) DEFINITIONS.delete(key);
  const definitions = candidates.filter((candidate) => {
    if (DEFINITIONS.has(candidate.key)) return false;
    DEFINITIONS.set(candidate.key, candidate);
    return true;
  });
  useExtensionSettings.setState({ definitions });
}

/** Returns `value` if it is acceptable for the setting, otherwise the default. */
export function sanitize(definition: SettingDefinition, value: unknown): SettingValue {
  const fallback = definition.default;
  if (Array.isArray(fallback))
    return Array.isArray(value) && value.every((v) => typeof v === 'string') ? value : fallback;
  if (typeof value !== typeof fallback) return fallback;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return fallback;
    return Math.min(definition.max ?? value, Math.max(definition.min ?? value, value));
  }
  if (definition.options && !definition.options.some((o) => o.value === value)) return fallback;
  return value as SettingValue;
}

/**
 * Answers the interface's backend calls in the browser. Files, search, Git, settings and a
 * small shell work on data in memory; what needs programs on a computer says so.
 */
import type { Channel } from '@tauri-apps/api/core';
import type {
  DetectedAdapter,
  FileMatches,
  HistoryEntry,
  SearchOptions,
  TerminalOptions,
} from '../ipc';
import { DemoError, VirtualFiles } from './files';
import { DemoGit } from './git';
import { CHANGED, PROJECT, ROOT } from './project';
import { fuzzy, included, searchPattern, searchText } from './search';
import { DemoShell, type ShellHost } from './shell';

export interface DemoOptions {
  platform: 'macos' | 'linux';
  version: string;
  /** Settings the interface starts with. */
  settings: Record<string, unknown>;
  run: ShellHost['run'];
  /** Tells the visitor something the interface itself has no message for. */
  notice: (text: string) => void;
}

type Args = Record<string, unknown>;
type TerminalMessage = ArrayBuffer | { exit: number | null };

const desktopOnly = (what: string): never => {
  throw new DemoError('demo', `${what} needs the desktop app.`);
};

const HISTORY = [
  {
    subject: 'Open the café',
    author: 'Mira Demo',
    time: 1_790_000_000,
    tree: { 'README.md': PROJECT['README.md']!, '.gitignore': PROJECT['.gitignore']! },
  },
  { subject: 'Take the first orders', author: 'Mira Demo', time: 1_790_400_000, tree: PROJECT },
];

const ADAPTERS: DetectedAdapter[] = (
  [
    ['lldb', 'LLDB'],
    ['gdb', 'GDB'],
    ['debugpy', 'debugpy'],
    ['go', 'Delve'],
  ] as const
).map(([id, name]) => ({
  id,
  name,
  command: 'demo',
  args: [],
  transport: 'stdio',
  installHint: '',
}));

export function createBackend(options: DemoOptions) {
  const files = new VirtualFiles(ROOT, PROJECT);
  const git = new DemoGit(files, ROOT, HISTORY);
  for (const [name, content] of Object.entries(CHANGED)) files.write(`${ROOT}/${name}`, content);

  const settings: Record<string, Record<string, unknown>> = {
    settings: { ...options.settings },
    keybindings: {},
  };
  const memory = new Map<string, string>();
  const versions: (HistoryEntry & { path: string; content: string })[] = [];
  const shells = new Map<number, DemoShell>();
  let lastShell = 0;
  let trusted = true;
  let roots = [ROOT];

  const spawn = ({ options: wanted, onEvent }: Args): number => {
    const channel = onEvent as Channel<TerminalMessage>;
    const { command, cwd } = wanted as TerminalOptions;
    const id = ++lastShell;
    const encoder = new TextEncoder();
    const shell = new DemoShell(
      {
        files,
        git,
        run: options.run,
        output: (text) => channel.onmessage(encoder.encode(text).buffer),
        exit: (code) => {
          shells.delete(id);
          channel.onmessage({ exit: code });
        },
      },
      cwd && files.isDir(cwd) ? cwd : ROOT,
    );
    shells.set(id, shell);
    // After the caller has learned the id.
    setTimeout(() => void shell.start(command), 0);
    return id;
  };

  const search = ({ query, options: wanted, onFile }: Args) => {
    const how = wanted as SearchOptions;
    const channel = onFile as Channel<FileMatches>;
    const pattern = searchPattern(query as string, how);
    const summary = { files: 0, matches: 0, truncated: false, skipped: 0 };
    for (const path of roots.flatMap((root) => files.below(root))) {
      if (!included(path.slice(ROOT.length + 1), how.include, how.exclude)) continue;
      const matches = searchText(files.read(path).content, pattern);
      if (!matches.length) continue;
      summary.files++;
      summary.matches += matches.length;
      channel.onmessage({ path, matches });
    }
    return summary;
  };

  const handlers: Record<string, (args: Args) => unknown> = {
    app_init: () => ({
      version: options.version,
      platform: options.platform,
      arch: '',
      tauri: '',
      webview: '',
      configDir: '/demo/config',
      initialFolders: [ROOT],
      home: '/demo',
    }),
    app_ready: () => 0,
    app_quit: () => null,
    window_new: () => desktopOnly('A second window'),

    workspace_set: (args) => {
      roots = (args.roots as string[]).filter(files.isDir);
      const onChange = args.onChange as Channel<string[]>;
      files.listener = (paths) => onChange.onmessage(paths);
      return { roots, trusted };
    },
    workspace_set_trust: (args) => {
      trusted = args.trusted as boolean;
      return { roots, trusted };
    },

    fs_list_dir: ({ path }) => files.list(path as string),
    fs_read: ({ path }) => ({
      ...files.read(path as string),
      bom: false,
      eol: 'lf',
      readonly: false,
    }),
    fs_write: ({ path, content, expectedStamp, recordHistory }) => {
      const file = path as string;
      if (recordHistory && files.isFile(file)) {
        const before = files.read(file).content;
        versions.push({
          id: versions.length + 1,
          path: file,
          content: before,
          savedAt: Date.now(),
          size: before.length,
        });
      }
      return files.write(file, content as string, expectedStamp as string | null);
    },
    fs_stamp: ({ path }) => files.stamp(path as string),
    fs_create_file: ({ path }) => files.createFile(path as string),
    fs_create_dir: ({ path }) => files.createDir(path as string),
    fs_rename: ({ from, to }) => files.rename(from as string, to as string),
    fs_copy: ({ from, directory }) => files.copy(from as string, directory as string),
    fs_trash: ({ path }) => files.remove(path as string),
    fs_is_dir: ({ path }) => files.isDir(path as string),

    search_text: search,
    search_cancel: () => null,
    search_replace: ({ files: chosen, query, options: wanted, replacement }) => {
      const how = wanted as SearchOptions;
      const pattern = searchPattern(query as string, how);
      const done = { files: 0, replacements: 0 };
      for (const path of chosen as string[]) {
        const before = files.read(path).content;
        const found = searchText(before, pattern).length;
        if (!found) continue;
        const text = replacement as string;
        // A regular expression can refer to its groups; plain text is taken as it is.
        files.write(
          path,
          how.regex ? before.replace(pattern, text) : before.replace(pattern, () => text),
        );
        done.files++;
        done.replacements += found;
      }
      return done;
    },
    search_files: ({ query, limit }) =>
      roots
        .flatMap((root) => files.below(root))
        .flatMap((path) => {
          const relative = path.slice(ROOT.length + 1);
          const found = fuzzy(query as string, relative);
          return found ? [{ path, relative, ...found }] : [];
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, limit as number),

    git_root: ({ repo }) => (`${repo as string}/`.startsWith(`${ROOT}/`) ? ROOT : null),
    git_init: () => null,
    git_status: () => git.status(),
    git_stage: ({ paths }) => git.stage(paths as string[]),
    git_unstage: ({ paths }) => git.unstage(paths as string[]),
    git_discard: ({ paths }) => git.discard(paths as string[]),
    git_commit: ({ message, amend }) => git.commit(message as string, amend as boolean),
    git_show: ({ revision, path }) => git.show(revision as string, path as string),
    git_log: ({ limit, path }) => git.log(limit as number, path as string | null),
    git_commit_files: ({ revision }) => git.commitFiles(revision as string),
    git_branches: () => git.branches(),
    git_checkout: ({ branch }) => git.checkout(branch as string),
    git_create_branch: ({ name }) => git.createBranch(name as string),
    git_blame: ({ path }) => git.blame(path as string),
    git_merge: () => desktopOnly('Merging'),
    git_abort_merge: () => desktopOnly('Merging'),
    git_fetch: () => desktopOnly('Talking to a Git server'),
    git_pull: () => desktopOnly('Talking to a Git server'),
    git_push: () => desktopOnly('Talking to a Git server'),

    terminal_spawn: spawn,
    terminal_write: ({ id, data }) => void shells.get(id as number)?.input(data as string),
    terminal_resize: () => null,
    terminal_ack: () => null,
    terminal_kill: ({ id }) => void shells.delete(id as number),
    terminal_shells: () => [{ name: 'demo shell', path: 'demo' }],

    // No language servers in a browser tab, so none is announced as missing.
    lsp_detect: () => [],
    dap_detect: () => ADAPTERS,
    process_start: () => desktopOnly('Debugging'),
    process_send: () => null,
    process_stop: () => null,

    config_load: ({ file }) => ({ ...settings[file as string] }),
    config_save: ({ file, value }) => {
      settings[file as string] = value as Record<string, unknown>;
    },
    config_update: ({ file, key, value }) => {
      const all = settings[file as string]!;
      if (value === null) delete all[key as string];
      else all[key as string] = value;
      return { ...all };
    },
    config_path: () => desktopOnly('The settings file'),
    recent_list: () => [],
    recent_remove: () => null,
    // A web page cannot reach the Discord app.
    presence_set: () => undefined,
    kv_get: ({ key }) => memory.get(key as string) ?? null,
    kv_set: ({ key, value }) => void memory.set(key as string, value as string),
    history_list: ({ path }) =>
      versions
        .filter((v) => v.path === path)
        .map(({ id, savedAt, size }) => ({ id, savedAt, size }))
        .reverse(),
    history_content: ({ id }) => versions.find((v) => v.id === id)?.content ?? null,

    ext_list: () => ({ extensions: [], problems: [] }),
    ext_install: () => desktopOnly('Installing extensions'),
    market_requests: () => [],
    market_list: () => desktopOnly('The marketplace'),
    market_readme: () => desktopOnly('The marketplace'),

    'plugin:dialog|open': () => {
      options.notice('Opening your own files needs the desktop app.');
      return null;
    },
    'plugin:dialog|save': (args) =>
      (args.options as { defaultPath?: string }).defaultPath ?? `${ROOT}/untitled.txt`,
    'plugin:clipboard-manager|write_text': (args) =>
      navigator.clipboard.writeText(args.text as string),
    'plugin:clipboard-manager|read_text': () => navigator.clipboard.readText(),
    'plugin:opener|open_url': ({ url }) => void window.open(url as string, '_blank', 'noopener'),
    'plugin:opener|reveal_item_in_dir': () => desktopOnly('The file manager'),
    // Otherwise “no answer” would read as “this is the newest version”.
    'plugin:updater|check': () => desktopOnly('Updating'),
    'plugin:webview|set_webview_zoom': ({ value }) => {
      document.body.style.zoom = String(value);
    },
  };

  return async (command: string, payload?: unknown): Promise<unknown> => {
    const handler = handlers[command];
    if (handler) return handler((payload ?? {}) as Args);
    // Window chrome and the like have nothing to do in a browser tab.
    if (command.startsWith('plugin:')) return null;
    throw new DemoError('demo', `The web demo cannot do this (${command}).`);
  };
}

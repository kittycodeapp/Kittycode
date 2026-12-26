/** Typed wrappers around the Tauri commands in `apps/desktop/src-tauri/src/commands`. */
import { Channel, invoke } from '@tauri-apps/api/core';
import { setOs } from '../lib/os';
import { fromNative } from '../lib/paths';

export interface AppInfo {
  version: string;
  platform: 'macos' | 'linux' | 'windows';
  /** For the About window. */
  arch: string;
  tauri: string;
  webview: string;
  configDir: string;
  initialFolders: string[];
  home: string | null;
}
/** What the Discord profile shows. It carries names, never a path. */
export interface Editing {
  folder: string | null;
  file: {
    name: string | null;
    language: string;
    languageName: string;
    line: number;
    lines: number;
  } | null;
  errors: number | null;
  theme: string;
}
export interface WorkspaceInfo {
  roots: string[];
  trusted: boolean;
}
export interface DirEntry {
  name: string;
  path: string;
  kind: 'dir' | 'file';
  symlink: boolean;
  ignored: boolean;
}
export interface TextFile {
  content: string;
  bom: boolean;
  eol: 'lf' | 'crlf';
  stamp: string;
  readonly: boolean;
}
export interface SearchOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
  include: string[];
  exclude: string[];
  maxResults?: number;
}
export interface SearchMatch {
  line: number;
  column: number;
  endColumn: number;
  preview: string;
  previewStart: number;
  previewEnd: number;
}
export interface FileMatches {
  path: string;
  matches: SearchMatch[];
}
export interface SearchSummary {
  files: number;
  matches: number;
  truncated: boolean;
  skipped: number;
}
export interface FileHit {
  path: string;
  relative: string;
  score: number;
  indices: number[];
}
export interface GitEntry {
  path: string;
  originalPath: string | null;
  index: string;
  worktree: string;
  conflicted: boolean;
  untracked: boolean;
}
export interface GitStatus {
  branch: string | null;
  head: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  entries: GitEntry[];
  merging: boolean;
}
export interface GitCommit {
  hash: string;
  shortHash: string;
  author: string;
  email: string;
  time: number;
  subject: string;
  parents: string[];
  refs: string;
}
export interface GitCommitFile {
  status: string;
  path: string;
  originalPath: string | null;
}
export interface GitBranch {
  name: string;
  current: boolean;
  remote: boolean;
  upstream: string | null;
}
export interface BlameLine {
  line: number;
  shortHash: string;
  author: string;
  time: number;
  summary: string;
  uncommitted: boolean;
}
export interface ShellInfo {
  name: string;
  path: string;
}
export interface TerminalOptions {
  shell?: string;
  command?: string;
  cwd?: string;
  env?: Record<string, string>;
  cols: number;
  rows: number;
}
export interface DetectedServer {
  id: string;
  name: string;
  languages: string[];
  command: string | null;
  args: string[];
  installHint: string;
}
export interface DetectedAdapter {
  id: string;
  name: string;
  command: string | null;
  args: string[];
  transport: 'stdio' | 'tcp';
  installHint: string;
}
export interface LaunchSpec {
  command: string;
  args: string[];
  cwd?: string;
  env?: Record<string, string>;
  transport?: 'stdio' | 'tcp' | 'connect';
  /** For `connect`: the local port a server is already listening on. */
  port?: number;
}
export type ProcessEvent =
  | { type: 'message'; data: string }
  | { type: 'log'; data: string }
  | { type: 'closed'; data: number | null };
export interface HistoryEntry {
  id: number;
  savedAt: number;
  size: number;
}
export type Permission =
  'workspace.read' | 'workspace.write' | 'editor.read' | 'editor.write' | 'notifications';
export interface ExtensionManifest {
  publisher: string;
  name: string;
  version: string;
  displayName: string;
  description: string;
  license: string;
  main: string | null;
  permissions: Permission[];
  contributes: Record<string, unknown> | null;
}
/** One of the list of the marketplace. */
export interface MarketListed {
  entry: MarketOffer['entry'] & { license: string };
  downloads: number | null;
}

/** An extension as the marketplace lists it. */
export interface MarketOffer {
  entry: {
    id: string;
    publisher: string;
    displayName: string;
    description: string;
    version: string;
    permissions: InstalledExtension['manifest']['permissions'];
    /** Identifies the package the user is shown. */
    sha256: string;
  };
  status: 'new' | 'update' | 'installed';
}

export interface InstalledExtension {
  id: string;
  manifest: ExtensionManifest;
  enabled: boolean;
  needsApproval: boolean;
}
export interface ExtensionListing {
  extensions: InstalledExtension[];
  problems: string[];
}
export type ConfigFile = 'settings' | 'keybindings';

// Paths enter the interface here, so this is where Windows paths take its form.
const withPath = <T extends { path: string }>(item: T): T => ({
  ...item,
  path: fromNative(item.path),
});
const workspace = (info: WorkspaceInfo): WorkspaceInfo => ({
  ...info,
  roots: info.roots.map(fromNative),
});

export interface DetectedAgents {
  /** Where each installed agent is, by its id. */
  programs: Record<string, string>;
  path: string;
  home: string;
}

export const api = {
  appInit: async (): Promise<AppInfo> => {
    const info = await invoke<AppInfo>('app_init');
    setOs(info.platform);
    return {
      ...info,
      configDir: fromNative(info.configDir),
      initialFolders: info.initialFolders.map(fromNative),
      home: info.home === null ? null : fromNative(info.home),
    };
  },
  appReady: () => invoke<number>('app_ready'),
  appQuit: () => invoke<void>('app_quit'),
  appRestart: () => invoke<void>('app_restart'),
  presenceSet: (applicationId: string, editing: Editing | null) =>
    invoke<void>('presence_set', { applicationId, editing }),
  windowNew: (folder?: string) => invoke<void>('window_new', { folder: folder ?? null }),

  workspaceSet: (roots: string[], onChange: (paths: string[]) => void) => {
    const channel = new Channel<string[]>();
    channel.onmessage = (paths) => onChange(paths.map(fromNative));
    return invoke<WorkspaceInfo>('workspace_set', { roots, onChange: channel }).then(workspace);
  },
  workspaceSetTrust: (trusted: boolean) =>
    invoke<WorkspaceInfo>('workspace_set_trust', { trusted }).then(workspace),
  listDir: (path: string) =>
    invoke<DirEntry[]>('fs_list_dir', { path }).then((entries) => entries.map(withPath)),
  readFile: (path: string) => invoke<TextFile>('fs_read', { path }),
  writeFile: (
    path: string,
    content: string,
    bom: boolean,
    expectedStamp: string | null,
    recordHistory: boolean,
  ) => invoke<string>('fs_write', { path, content, bom, expectedStamp, recordHistory }),
  stamp: (path: string) => invoke<string | null>('fs_stamp', { path }),
  createFile: (path: string) => invoke<void>('fs_create_file', { path }),
  createDir: (path: string) => invoke<void>('fs_create_dir', { path }),
  rename: (from: string, to: string) => invoke<void>('fs_rename', { from, to }),
  copy: (from: string, directory: string) =>
    invoke<string>('fs_copy', { from, directory }).then(fromNative),
  trash: (path: string) => invoke<void>('fs_trash', { path }),
  isDir: (path: string) => invoke<boolean>('fs_is_dir', { path }),

  searchText: (
    id: number,
    query: string,
    options: SearchOptions,
    onFile: (file: FileMatches) => void,
  ) => {
    const channel = new Channel<FileMatches>();
    channel.onmessage = (file) => onFile(withPath(file));
    return invoke<SearchSummary>('search_text', { id, query, options, onFile: channel });
  },
  searchCancel: (id: number) => invoke<void>('search_cancel', { id }),
  searchReplace: (files: string[], query: string, options: SearchOptions, replacement: string) =>
    invoke<{ files: number; replacements: number }>('search_replace', {
      files,
      query,
      options,
      replacement,
    }),
  searchFiles: (query: string, limit: number) =>
    invoke<FileHit[]>('search_files', { query, limit }).then((hits) =>
      hits.map((hit) => ({ ...withPath(hit), relative: fromNative(hit.relative) })),
    ),

  git: {
    root: (repo: string) =>
      invoke<string | null>('git_root', { repo }).then((root) => root && fromNative(root)),
    init: (repo: string) => invoke<void>('git_init', { repo }),
    status: (repo: string) => invoke<GitStatus>('git_status', { repo }),
    stage: (repo: string, paths: string[]) => invoke<void>('git_stage', { repo, paths }),
    unstage: (repo: string, paths: string[]) => invoke<void>('git_unstage', { repo, paths }),
    discard: (repo: string, paths: string[]) => invoke<void>('git_discard', { repo, paths }),
    commit: (repo: string, message: string, amend: boolean) =>
      invoke<void>('git_commit', { repo, message, amend }),
    show: (repo: string, revision: string, path: string) =>
      invoke<string>('git_show', { repo, revision, path }),
    log: (repo: string, limit: number, path?: string) =>
      invoke<GitCommit[]>('git_log', { repo, limit, path: path ?? null }),
    commitFiles: (repo: string, revision: string) =>
      invoke<GitCommitFile[]>('git_commit_files', { repo, revision }),
    branches: (repo: string) => invoke<GitBranch[]>('git_branches', { repo }),
    checkout: (repo: string, branch: string, remote: boolean) =>
      invoke<void>('git_checkout', { repo, branch, remote }),
    createBranch: (repo: string, name: string) => invoke<void>('git_create_branch', { repo, name }),
    merge: (repo: string, branch: string) => invoke<string>('git_merge', { repo, branch }),
    abortMerge: (repo: string) => invoke<void>('git_abort_merge', { repo }),
    fetch: (repo: string) => invoke<string>('git_fetch', { repo }),
    pull: (repo: string) => invoke<string>('git_pull', { repo }),
    push: (repo: string) => invoke<string>('git_push', { repo }),
    blame: (repo: string, path: string) => invoke<BlameLine[]>('git_blame', { repo, path }),
  },

  terminal: {
    spawn: (
      options: TerminalOptions,
      onData: (data: Uint8Array) => void,
      onExit: (code: number | null) => void,
    ) => {
      const channel = new Channel<ArrayBuffer | number[] | { exit: number | null }>();
      channel.onmessage = (message) => {
        if (message instanceof ArrayBuffer) onData(new Uint8Array(message));
        else if (Array.isArray(message)) onData(Uint8Array.from(message));
        else onExit(message.exit);
      };
      return invoke<number>('terminal_spawn', { options, onEvent: channel });
    },
    write: (id: number, data: string) => invoke<void>('terminal_write', { id, data }),
    resize: (id: number, cols: number, rows: number) =>
      invoke<void>('terminal_resize', { id, cols, rows }),
    ack: (id: number, bytes: number) => invoke<void>('terminal_ack', { id, bytes }),
    kill: (id: number) => invoke<void>('terminal_kill', { id }),
    shells: () => invoke<ShellInfo[]>('terminal_shells'),
  },

  agentsDetect: (fresh: boolean) => invoke<DetectedAgents>('agents_detect', { fresh }),
  agentsSignedIn: (id: string) => invoke<boolean | null>('agents_signed_in', { id }),
  lspDetect: () => invoke<DetectedServer[]>('lsp_detect'),
  dapDetect: () => invoke<DetectedAdapter[]>('dap_detect'),
  processStart: (spec: LaunchSpec, onEvent: (event: ProcessEvent) => void) => {
    const channel = new Channel<ProcessEvent>();
    channel.onmessage = onEvent;
    return invoke<number>('process_start', { spec, onEvent: channel });
  },
  processSend: (id: number, message: string) => invoke<void>('process_send', { id, message }),
  processStop: (id: number) => invoke<void>('process_stop', { id }),

  configLoad: (file: ConfigFile) => invoke<Record<string, unknown>>('config_load', { file }),
  configSave: (file: ConfigFile, value: unknown) => invoke<void>('config_save', { file, value }),
  configUpdate: (file: ConfigFile, key: string, value: unknown) =>
    invoke<Record<string, unknown>>('config_update', { file, key, value: value ?? null }),
  configPath: (file: ConfigFile) => invoke<string>('config_path', { file }).then(fromNative),
  recentList: () => invoke<string[]>('recent_list').then((paths) => paths.map(fromNative)),
  recentRemove: (path: string) => invoke<void>('recent_remove', { path }),
  kvGet: (key: string) => invoke<string | null>('kv_get', { key }),
  kvSet: (key: string, value: string) => invoke<void>('kv_set', { key, value }),
  historyList: (path: string) => invoke<HistoryEntry[]>('history_list', { path }),
  historyContent: (id: number) => invoke<string | null>('history_content', { id }),

  market: {
    list: () => invoke<MarketListed[]>('market_list'),
    readme: (id: string) => invoke<string>('market_readme', { id }),
    /** What links have asked for and nobody has shown yet. */
    requests: () => invoke<string[]>('market_requests'),
    offer: (id: string) => invoke<MarketOffer>('market_offer', { id }),
    install: (id: string, sha256: string) =>
      invoke<InstalledExtension>('market_install', { id, sha256 }),
  },

  ext: {
    list: () => invoke<ExtensionListing>('ext_list'),
    install: (source: string) => invoke<InstalledExtension>('ext_install', { source }),
    uninstall: (id: string) => invoke<void>('ext_uninstall', { id }),
    setEnabled: (id: string, enabled: boolean) =>
      invoke<InstalledExtension>('ext_set_enabled', { id, enabled }),
    readAsset: (id: string, path: string) => invoke<string>('ext_read_asset', { id, path }),
    checkEdit: (id: string, path: string) => invoke<void>('ext_check_edit', { id, path }),
    readWorkspace: (id: string, path: string) => invoke<string>('ext_read_workspace', { id, path }),
    writeWorkspace: (id: string, path: string, content: string) =>
      invoke<void>('ext_write_workspace', { id, path, content }),
  },
};

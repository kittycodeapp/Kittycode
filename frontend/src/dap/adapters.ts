/** What differs between the supported debug adapters. */

export interface LaunchConfig {
  name: string;
  type: string;
  request: 'launch' | 'attach';
  program?: string;
  args?: string[] | string;
  cwd?: string;
  env?: Record<string, string>;
  stopOnEntry?: boolean;
  /** A shell command run before starting, e.g. `cargo build`. */
  preLaunchCommand?: string;
  [key: string]: unknown;
}

/** Ids as reported by the backend's adapter detection. */
export type AdapterId = 'lldb' | 'debugpy' | 'gdb' | 'go';

const ALIASES: Record<string, AdapterId> = {
  lldb: 'lldb',
  'lldb-dap': 'lldb',
  codelldb: 'lldb',
  cppdbg: 'lldb',
  debugpy: 'debugpy',
  python: 'debugpy',
  gdb: 'gdb',
  go: 'go',
  delve: 'go',
};

export const adapterFor = (type: string): AdapterId | undefined => ALIASES[type];

/** Keys the IDE uses itself and does not forward to the adapter. */
const OWN_KEYS = new Set(['name', 'type', 'request', 'preLaunchCommand', 'preLaunchTask']);

/**
 * The local port to connect to when the program serves the protocol itself, as with
 * `python -m debugpy --listen`. `null` when an adapter has to be started.
 */
export function serverPort(adapter: AdapterId, config: LaunchConfig): number | null {
  if (adapter !== 'debugpy' || config.request !== 'attach' || config.processId !== undefined)
    return null;
  const target = config.connect as { host?: string; port?: number | string } | undefined;
  const port = Number(target?.port ?? config.port);
  if (!port) return null;
  const host = target?.host ?? (config.host as string | undefined) ?? '127.0.0.1';
  if (host !== '127.0.0.1' && host !== 'localhost')
    throw new Error(
      'Only a program on this computer can be attached to. Forward its port to localhost first.',
    );
  return port;
}

/** The arguments of the `launch` or `attach` request in the adapter's own dialect. */
export function launchArguments(
  adapter: AdapterId,
  config: LaunchConfig,
  defaults: { stopOnEntry: boolean; cwd: string },
): Record<string, unknown> {
  const given = Object.fromEntries(
    Object.entries(config).filter(([key]) => !OWN_KEYS.has(key)),
  );
  if (config.request === 'attach') {
    // Where to connect is for the IDE; the server at the other end must not see it.
    if (serverPort(adapter, config) !== null) {
      delete given.connect;
      delete given.host;
      delete given.port;
    }
    // debugpy drops an empty argument object on its way to the program, which then fails.
    if (adapter === 'debugpy') given.justMyCode ??= true;
    return given;
  }
  const stopOnEntry = config.stopOnEntry ?? defaults.stopOnEntry;
  const args: Record<string, unknown> = {
    ...given,
    cwd: config.cwd ?? defaults.cwd,
    args: config.args ?? [],
    stopOnEntry,
  };
  if (adapter === 'lldb') {
    // Every version of lldb-dap understands the list form.
    if (config.env) args.env = Object.entries(config.env).map(([k, v]) => `${k}=${v}`);
  } else if (adapter === 'debugpy') {
    args.console = 'internalConsole';
    args.justMyCode = config.justMyCode ?? true;
  } else if (adapter === 'gdb') {
    delete args.stopOnEntry;
    args.stopAtBeginningOfMainSubprogram = stopOnEntry;
  } else if (adapter === 'go') {
    args.mode = config.mode ?? 'debug';
  }
  return args;
}

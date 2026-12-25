/** Debug configurations: `launch.json` files, defaults and `${…}` variables. */
import { parse, printParseErrorCode, type ParseError } from 'jsonc-parser';
import type { LaunchConfig } from '../dap/adapters';
import { os } from '../lib/os';

export function parseLaunchFile(text: string): LaunchConfig[] {
  const errors: ParseError[] = [];
  const file = parse(text, errors, { allowTrailingComma: true }) as {
    configurations?: unknown;
  } | null;
  if (errors.length)
    throw new Error(
      `launch.json is not valid: ${printParseErrorCode(errors[0]!.error)} at offset ${errors[0]!.offset}`,
    );
  const list = Array.isArray(file?.configurations) ? file.configurations : [];
  return list.filter((entry): entry is LaunchConfig => {
    const config = entry as Partial<LaunchConfig> | null;
    return (
      typeof config?.name === 'string' &&
      typeof config.type === 'string' &&
      (config.request === 'launch' || config.request === 'attach')
    );
  });
}

export interface ProjectFacts {
  /** Contents of the workspace's `Cargo.toml`, if there is one. */
  cargoToml: string | null;
  /** The file in the active editor. */
  activeFile: string | null;
}

/** Configurations offered when a project has no `launch.json`. */
export function defaultConfigurations(facts: ProjectFacts): LaunchConfig[] {
  const configs: LaunchConfig[] = [];
  const windows = os() === 'windows';
  const exe = windows ? '.exe' : '';
  const crate =
    facts.cargoToml && /^\[package\][^[]*?^name\s*=\s*"([^"]+)"/ms.exec(facts.cargoToml);
  if (crate)
    configs.push({
      name: `Debug ${crate[1]} (Cargo)`,
      type: 'lldb',
      request: 'launch',
      program: `\${workspaceFolder}/target/debug/${crate[1]}${exe}`,
      preLaunchCommand: 'cargo build',
    });
  if (facts.activeFile?.endsWith('.py'))
    configs.push({
      name: 'Debug current Python file',
      type: 'debugpy',
      request: 'launch',
      program: '${file}',
    });
  if (facts.activeFile && /\.(c|cc|cpp|cxx)$/.test(facts.activeFile)) {
    // Windows has no `cc`; LLVM, which brings the debugger, brings Clang too.
    const c = /\.c$/.test(facts.activeFile);
    const compiler = windows ? (c ? 'clang' : 'clang++') : c ? 'cc' : 'c++';
    const program = `\${fileDirname}/\${fileBasenameNoExtension}${exe}`;
    configs.push({
      name: 'Compile and debug current file',
      type: 'lldb',
      request: 'launch',
      program,
      preLaunchCommand: `${compiler} -g -O0 -o "${program}" "\${file}"`,
    });
  }
  return configs;
}

export const LAUNCH_TEMPLATE = `{
  // Debug configurations of this project. Supported types: lldb, gdb, debugpy, go.
  "version": "0.2.0",
  "configurations": [
    {
      "name": "Launch program",
      "type": "lldb",
      "request": "launch",
      "program": "\${workspaceFolder}/target/debug/my-program",
      "args": [],
      "preLaunchCommand": "cargo build"
    }
  ]
}
`;

export interface VariableContext {
  workspaceFolder: string;
  file: string | null;
}

const FILE_VARIABLES = [
  'file',
  'fileDirname',
  'fileBasename',
  'fileBasenameNoExtension',
  'relativeFile',
];

export interface SubstituteOptions {
  /** Leaves other `${NAME}` as they are, for a shell to resolve. */
  keepUnknown?: boolean;
}

/** Replaces `${…}` variables in every string of a configuration. */
export function substitute<T>(
  value: T,
  context: VariableContext,
  options: SubstituteOptions = {},
): T {
  if (typeof value === 'string') return substituteText(value, context, options) as T;
  if (Array.isArray(value)) return value.map((item) => substitute(item, context, options)) as T;
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, substitute(item, context, options)]),
    ) as T;
  return value;
}

function substituteText(
  text: string,
  { workspaceFolder, file }: VariableContext,
  { keepUnknown }: SubstituteOptions,
): string {
  // Names with a colon are VS Code's `${env:X}`, `${config:X}` and so on.
  return text.replace(/\$\{(\w+(?::[\w.-]+)?)\}/g, (whole, name: string) => {
    if (name === 'workspaceFolder' || name === 'workspaceRoot') return workspaceFolder;
    if (name === 'workspaceFolderBasename') return workspaceFolder.split('/').pop()!;
    if (!FILE_VARIABLES.includes(name)) {
      if (keepUnknown && !name.includes(':')) return whole;
      throw new Error(`The variable ${whole} is not supported.`);
    }
    if (!file) throw new Error(`Open a file first: the configuration uses ${whole}.`);
    const base = file.slice(file.lastIndexOf('/') + 1);
    const dot = base.lastIndexOf('.');
    switch (name) {
      case 'file':
        return file;
      case 'fileDirname':
        return file.slice(0, file.lastIndexOf('/'));
      case 'fileBasename':
        return base;
      case 'fileBasenameNoExtension':
        return dot > 0 ? base.slice(0, dot) : base;
      default:
        return file.startsWith(`${workspaceFolder}/`)
          ? file.slice(workspaceFolder.length + 1)
          : file;
    }
  });
}

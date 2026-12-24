import { basename, extname } from '../lib/paths';

const BY_EXTENSION: Record<string, string> = {
  rs: 'rust',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascript',
  json: 'json',
  jsonc: 'json',
  'code-workspace': 'json',
  'purrsmith-workspace': 'json',
  html: 'html',
  htm: 'html',
  vue: 'html',
  css: 'css',
  scss: 'scss',
  less: 'less',
  py: 'python',
  pyi: 'python',
  md: 'markdown',
  markdown: 'markdown',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hh: 'cpp',
  hxx: 'cpp',
  go: 'go',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  xml: 'xml',
  svg: 'xml',
  plist: 'xml',
  sql: 'sql',
};

const BY_NAME: Record<string, string> = {
  'Cargo.lock': 'toml',
  '.bashrc': 'shell',
  '.zshrc': 'shell',
  '.profile': 'shell',
};

export function languageFor(path: string): string {
  return BY_NAME[basename(path)] ?? BY_EXTENSION[extname(path)] ?? 'plaintext';
}

/** The language identifier a language server expects, which distinguishes TSX and JSX. */
export function lspLanguageId(path: string, language: string): string {
  const extension = extname(path);
  if (extension === 'tsx') return 'typescriptreact';
  if (extension === 'jsx') return 'javascriptreact';
  return language === 'shell' ? 'shellscript' : language;
}

export const LANGUAGE_NAMES: Record<string, string> = {
  plaintext: 'Plain Text',
  rust: 'Rust',
  typescript: 'TypeScript',
  javascript: 'JavaScript',
  json: 'JSON',
  html: 'HTML',
  css: 'CSS',
  scss: 'SCSS',
  less: 'Less',
  python: 'Python',
  markdown: 'Markdown',
  yaml: 'YAML',
  toml: 'TOML',
  c: 'C',
  cpp: 'C++',
  go: 'Go',
  shell: 'Shell',
  xml: 'XML',
  sql: 'SQL',
};

export function languageName(path: string | null, language: string): string {
  if (path && extname(path) === 'tsx') return 'TypeScript JSX';
  if (path && extname(path) === 'jsx') return 'JavaScript JSX';
  return LANGUAGE_NAMES[language] ?? language;
}

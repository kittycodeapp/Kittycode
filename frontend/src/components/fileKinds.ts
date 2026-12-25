/**
 * What a file is, going by its name: the letters, color and logo its icon is drawn from. The
 * logo shapes come from Simple Icons (CC0); the marks themselves belong to their owners.
 */
import {
  siC,
  siCplusplus,
  siCss,
  siDart,
  siDocker,
  siGit,
  siGnubash,
  siGo,
  siHtml5,
  siJavascript,
  siJson,
  siKotlin,
  siLess,
  siLua,
  siMarkdown,
  siNpm,
  siOpenjdk,
  siPhp,
  siPython,
  siReact,
  siRuby,
  siRust,
  siSass,
  siSvelte,
  siSvg,
  siSwift,
  siToml,
  siTypescript,
  siVuedotjs,
  siXml,
  siYaml,
  siZig,
} from 'simple-icons';
import { basename, extname } from '../lib/paths';

export interface FileKind {
  /** Up to two characters, for the lettered icons. */
  label: string;
  color: string;
  /** A logo on a grid of 24. */
  logo?: string;
  /** Drawn where there is no logo. */
  symbol?: 'image' | 'lock' | 'database' | 'text' | 'terminal';
}

type Logo = { path: string };

const kind = (
  label: string,
  color: string,
  logo?: Logo,
  symbol?: FileKind['symbol'],
): FileKind => ({ label, color, logo: logo?.path, symbol });

const RUST = kind('RS', '#e8825a', siRust);
const TYPESCRIPT = kind('TS', '#4c93e6', siTypescript);
const JAVASCRIPT = kind('JS', '#d9b51f', siJavascript);
const PYTHON = kind('PY', '#4a8fc7', siPython);
const YAML = kind('YM', '#c4607a', siYaml);
const SHELL = kind('$_', '#4fae6d', siGnubash);
const IMAGE = kind('IM', '#9b6fc4', undefined, 'image');
const DOCKER = kind('DK', '#3d97e0', siDocker);
const GIT = kind('GT', '#e0703f', siGit);
const NPM = kind('NP', '#d9534f', siNpm);

const BY_NAME: Record<string, FileKind> = {
  dockerfile: DOCKER,
  '.dockerignore': DOCKER,
  'docker-compose.yml': DOCKER,
  'docker-compose.yaml': DOCKER,
  '.gitignore': GIT,
  '.gitattributes': GIT,
  '.gitmodules': GIT,
  'package.json': NPM,
  'package-lock.json': NPM,
  '.npmrc': NPM,
};

const BY_EXTENSION: Record<string, FileKind> = {
  rs: RUST,
  ts: TYPESCRIPT,
  mts: TYPESCRIPT,
  cts: TYPESCRIPT,
  tsx: kind('TX', '#38b6d6', siReact),
  js: JAVASCRIPT,
  mjs: JAVASCRIPT,
  cjs: JAVASCRIPT,
  jsx: kind('JX', '#2fb4c9', siReact),
  json: kind('{}', '#c99b2e', siJson),
  jsonc: kind('{}', '#c99b2e', siJson),
  html: kind('<>', '#e0703f', siHtml5),
  htm: kind('<>', '#e0703f', siHtml5),
  xml: kind('<>', '#8f79c9', siXml),
  css: kind('#', '#4c7fe0', siCss),
  scss: kind('#', '#d0669a', siSass),
  sass: kind('#', '#d0669a', siSass),
  less: kind('#', '#5c7fd6', siLess),
  vue: kind('VU', '#3fae7c', siVuedotjs),
  svelte: kind('SV', '#e0603f', siSvelte),
  py: PYTHON,
  pyi: PYTHON,
  md: kind('M↓', '#7c8ba1', siMarkdown),
  yaml: YAML,
  yml: YAML,
  toml: kind('TL', '#a86f4c', siToml),
  c: kind('C', '#6386c9', siC),
  h: kind('H', '#8f79c9', siC),
  cpp: kind('C+', '#5c7fd6', siCplusplus),
  cc: kind('C+', '#5c7fd6', siCplusplus),
  hpp: kind('H+', '#8f79c9', siCplusplus),
  go: kind('GO', '#2ea8bf', siGo),
  java: kind('JV', '#d98b2b', siOpenjdk),
  kt: kind('KT', '#9b6fc4', siKotlin),
  swift: kind('SW', '#e8825a', siSwift),
  rb: kind('RB', '#d9534f', siRuby),
  php: kind('PH', '#8f79c9', siPhp),
  lua: kind('LU', '#4c7fe0', siLua),
  dart: kind('DT', '#2ea8bf', siDart),
  zig: kind('ZG', '#d98b2b', siZig),
  sh: SHELL,
  bash: SHELL,
  zsh: SHELL,
  ps1: kind('$_', '#4c93e6', undefined, 'terminal'),
  sql: kind('SQ', '#c99b2e', undefined, 'database'),
  lock: kind('🔒', '#8a8a8a', undefined, 'lock'),
  txt: kind('≡', '#8a8a8a', undefined, 'text'),
  svg: kind('SV', '#d98b2b', siSvg),
  png: IMAGE,
  jpg: IMAGE,
  jpeg: IMAGE,
  gif: IMAGE,
  webp: IMAGE,
  ico: IMAGE,
};

export function fileKind(path: string): FileKind | undefined {
  return BY_NAME[basename(path).toLowerCase()] ?? BY_EXTENSION[extname(path)];
}

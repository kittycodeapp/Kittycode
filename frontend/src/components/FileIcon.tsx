/** A small colored badge per file type. */
import { extname } from '../lib/paths';

const ICONS: Record<string, [label: string, color: string]> = {
  rs: ['RS', '#e8825a'],
  ts: ['TS', '#4c93e6'],
  tsx: ['TX', '#38b6d6'],
  js: ['JS', '#d9b51f'],
  jsx: ['JX', '#2fb4c9'],
  mjs: ['JS', '#d9b51f'],
  cjs: ['JS', '#d9b51f'],
  json: ['{}', '#c99b2e'],
  html: ['<>', '#e0703f'],
  css: ['#', '#4c7fe0'],
  scss: ['#', '#d0669a'],
  py: ['PY', '#4a8fc7'],
  md: ['M↓', '#7c8ba1'],
  yaml: ['YM', '#c4607a'],
  yml: ['YM', '#c4607a'],
  toml: ['TL', '#a86f4c'],
  c: ['C', '#6386c9'],
  h: ['H', '#8f79c9'],
  cpp: ['C+', '#5c7fd6'],
  hpp: ['H+', '#8f79c9'],
  go: ['GO', '#2ea8bf'],
  sh: ['$_', '#4fae6d'],
  lock: ['🔒', '#8a8a8a'],
  svg: ['SV', '#d98b2b'],
  png: ['IM', '#9b6fc4'],
  jpg: ['IM', '#9b6fc4'],
};

export function FileIcon({ path }: { path: string }) {
  const [label, color] = ICONS[extname(path)] ?? ['≡', 'var(--color-text-muted)'];
  return (
    <span className="file-icon" style={{ color }} aria-hidden="true">
      {label}
    </span>
  );
}

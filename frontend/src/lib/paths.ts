/**
 * Path helpers. The interface writes every path with `/`, also on Windows (`C:/Users/…`).
 * What comes from the system passes through `fromNative` first.
 */
import { os } from './os';

export function fromNative(path: string): string {
  if (os() !== 'windows') return path;
  return path
    .replace(/^\\\\\?\\UNC\\/i, '//')
    .replace(/^\\\\\?\\/, '')
    .replaceAll('\\', '/')
    .replace(/^[a-z]:/, (drive) => drive.toUpperCase());
}

/** The form programs on this system write and expect, for those that compare text. */
export function toNative(path: string): string {
  return os() === 'windows' ? path.replaceAll('/', '\\') : path;
}

export function isAbsolute(path: string): boolean {
  return path.startsWith('/') || (os() === 'windows' && /^[A-Za-z]:([\\/]|$)/.test(path));
}

/** The path of a `file:` URI as Monaco and language servers write them. */
export function uriPath(uri: { path: string; authority?: string }): string {
  if (os() !== 'windows') return uri.path;
  if (uri.authority) return `//${uri.authority}${uri.path}`;
  return fromNative(uri.path.replace(/^\/(?=[A-Za-z]:)/, ''));
}
export function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1) || path;
}

export function dirname(path: string): string {
  const slash = path.lastIndexOf('/');
  if (slash <= 0) return '/';
  const parent = path.slice(0, slash);
  // The root of a drive keeps its slash: `C:` alone means something else on Windows.
  return /^[A-Za-z]:$/.test(parent) ? `${parent}/` : parent;
}

export function extname(path: string): string {
  const name = basename(path);
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase();
}

export function join(directory: string, name: string): string {
  return `${directory.replace(/\/+$/, '')}/${name}`;
}

/** True when `path` is `parent` or lies inside it. */
export function isInside(path: string, parent: string): boolean {
  return path === parent || path.startsWith(`${parent.replace(/\/+$/, '')}/`);
}

export function rootOf(path: string, roots: string[]): string | undefined {
  return roots
    .filter((root) => isInside(path, root))
    .sort((a, b) => b.length - a.length)
    .at(0);
}

export function relativeTo(path: string, roots: string[]): string {
  const root = rootOf(path, roots);
  if (!root) return path;
  const relative = path.slice(root.replace(/\/+$/, '').length + 1);
  return roots.length > 1 ? join(basename(root), relative) : relative;
}

/** Why a new file or folder name is not acceptable, or `null` when it is. */
export function invalidName(name: string): string | null {
  if (!name.trim()) return 'Enter a name';
  if (name.startsWith('/') || name.endsWith('/')) return 'The name must not start or end with "/"';
  if (name.split('/').some((part) => part === '' || part === '.' || part === '..'))
    return 'The name must not contain "." or ".." segments';
  if (name.includes('\0')) return 'The name contains a forbidden character';
  if (os() === 'windows') {
    const parts = name.split('/');
    if (parts.some((part) => /[<>:"\\|?*]/.test(part) || /[. ]$/.test(part)))
      return 'Windows does not allow < > : " \\ | ? * or a dot or space at the end';
    if (parts.some((part) => /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part)))
      return 'Windows reserves this name';
  }
  return null;
}

/** Path helpers for the POSIX paths the backend hands out. */
export function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1) || path;
}

export function dirname(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash <= 0 ? '/' : path.slice(0, slash);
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
  const relative = path.slice(root.length + 1);
  return roots.length > 1 ? join(basename(root), relative) : relative;
}

/** Why a new file or folder name is not acceptable, or `null` when it is. */
export function invalidName(name: string): string | null {
  if (!name.trim()) return 'Enter a name';
  if (name.startsWith('/') || name.endsWith('/')) return 'The name must not start or end with "/"';
  if (name.split('/').some((part) => part === '' || part === '.' || part === '..'))
    return 'The name must not contain "." or ".." segments';
  if (name.includes('\0')) return 'The name contains a forbidden character';
  return null;
}

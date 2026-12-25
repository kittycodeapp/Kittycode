/** A file system in memory, with the behavior the backend has towards the interface. */
import type { DirEntry } from '../ipc';

export class DemoError extends Error {
  constructor(
    readonly kind: string,
    message: string,
  ) {
    super(message);
  }
}

interface File {
  content: string;
  stamp: number;
}

export const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/')) || '/';
export const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

export class VirtualFiles {
  private files = new Map<string, File>();
  private dirs = new Set<string>(['/']);
  private stamps = 0;
  private changed = new Set<string>();
  private scheduled = false;
  /** Told which paths changed, like the backend's file watcher. */
  listener: ((paths: string[]) => void) | null = null;

  constructor(root: string, initial: Record<string, string>) {
    this.makeDirs(root);
    for (const [name, content] of Object.entries(initial)) {
      const path = `${root}/${name}`;
      this.makeDirs(parentOf(path));
      this.files.set(path, { content, stamp: ++this.stamps });
    }
  }

  isFile = (path: string): boolean => this.files.has(path);
  isDir = (path: string): boolean => this.dirs.has(path);
  exists = (path: string): boolean => this.isFile(path) || this.isDir(path);

  /** All files below `directory`, sorted. */
  below(directory: string): string[] {
    return [...this.files.keys()].filter((path) => path.startsWith(`${directory}/`)).sort();
  }

  list(directory: string): DirEntry[] {
    if (!this.isDir(directory)) throw new DemoError('not-found', `${directory} is not a folder`);
    const entry = (path: string, kind: DirEntry['kind']): DirEntry => ({
      name: nameOf(path),
      path,
      kind,
      symlink: false,
      ignored: ['target', 'node_modules'].includes(nameOf(path)),
    });
    const children = (paths: Iterable<string>) =>
      [...paths].filter((path) => path !== '/' && parentOf(path) === directory);
    const byName = (a: DirEntry, b: DirEntry) =>
      a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    return [
      ...children(this.dirs)
        .map((path) => entry(path, 'dir'))
        .sort(byName),
      ...children(this.files.keys())
        .map((path) => entry(path, 'file'))
        .sort(byName),
    ];
  }

  read(path: string): { content: string; stamp: string } {
    const file = this.files.get(path);
    if (!file) throw new DemoError('not-found', `${nameOf(path)} does not exist`);
    return { content: file.content, stamp: String(file.stamp) };
  }

  stamp(path: string): string | null {
    const file = this.files.get(path);
    return file ? String(file.stamp) : null;
  }

  write(path: string, content: string, expected: string | null = null): string {
    const current = this.stamp(path);
    if (expected !== null && current !== expected)
      throw new DemoError('conflict', `${nameOf(path)} changed on disk`);
    if (this.isDir(path)) throw new DemoError('exists', `${nameOf(path)} is a folder`);
    if (!this.isDir(parentOf(path)))
      throw new DemoError('not-found', `The folder of ${nameOf(path)} does not exist`);
    const stamp = ++this.stamps;
    this.files.set(path, { content, stamp });
    this.touch(path);
    return String(stamp);
  }

  createFile(path: string): void {
    if (this.exists(path)) throw new DemoError('exists', `${nameOf(path)} already exists`);
    this.makeDirs(parentOf(path));
    this.write(path, '');
  }

  createDir(path: string): void {
    if (this.exists(path)) throw new DemoError('exists', `${nameOf(path)} already exists`);
    this.makeDirs(path);
    this.touch(path);
  }

  /** Makes `path` and the folders above it. */
  makeDirs(path: string): void {
    for (let at = path; at !== '/' && !this.dirs.has(at); at = parentOf(at)) {
      if (this.files.has(at)) throw new DemoError('exists', `${nameOf(at)} is a file`);
      this.dirs.add(at);
    }
  }

  rename(from: string, to: string): void {
    if (!this.exists(from)) throw new DemoError('not-found', `${nameOf(from)} does not exist`);
    if (this.exists(to)) throw new DemoError('exists', `${nameOf(to)} already exists`);
    if (to.startsWith(`${from}/`)) throw new DemoError('io', 'A folder cannot move into itself');
    this.makeDirs(parentOf(to));
    this.duplicate(from, to);
    this.remove(from);
  }

  /** Copies `from` into `directory` under a free name and returns it. */
  copy(from: string, directory: string): string {
    const name = nameOf(from);
    const dot =
      this.isFile(from) && name.lastIndexOf('.') > 0 ? name.lastIndexOf('.') : name.length;
    let to = `${directory}/${name}`;
    for (let n = 1; this.exists(to); n++)
      to = `${directory}/${name.slice(0, dot)} copy${n > 1 ? ` ${n}` : ''}${name.slice(dot)}`;
    if (to.startsWith(`${from}/`)) throw new DemoError('io', 'A folder cannot copy into itself');
    this.duplicate(from, to);
    return to;
  }

  private duplicate(from: string, to: string): void {
    const file = this.files.get(from);
    if (file) {
      this.files.set(to, { content: file.content, stamp: ++this.stamps });
      return this.touch(to);
    }
    const dirs = [...this.dirs].filter((path) => path === from || path.startsWith(`${from}/`));
    for (const path of dirs) this.dirs.add(to + path.slice(from.length));
    for (const path of this.below(from)) this.duplicate(path, to + path.slice(from.length));
    this.touch(to);
  }

  remove(path: string): void {
    if (!this.exists(path)) throw new DemoError('not-found', `${nameOf(path)} does not exist`);
    for (const file of [path, ...this.below(path)]) if (this.files.delete(file)) this.touch(file);
    for (const dir of [...this.dirs])
      if (dir === path || dir.startsWith(`${path}/`)) this.dirs.delete(dir);
    this.touch(path);
  }

  private touch(path: string): void {
    this.changed.add(path);
    if (this.scheduled) return;
    this.scheduled = true;
    setTimeout(() => {
      this.scheduled = false;
      const paths = [...this.changed];
      this.changed.clear();
      this.listener?.(paths);
    }, 60);
  }
}

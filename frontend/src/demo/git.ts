/** A small model of Git over the virtual files: status, commits, branches, history. */
import type { BlameLine, GitBranch, GitCommit, GitCommitFile, GitEntry, GitStatus } from '../ipc';
import { DemoError, type VirtualFiles } from './files';

/** File contents by path relative to the repository. */
type Tree = Map<string, string>;

interface Commit {
  hash: string;
  parent: string | null;
  author: string;
  time: number;
  subject: string;
  tree: Tree;
}

const EMAIL = 'demo@example.invalid';
const IGNORED = /(^|\/)(target|node_modules)\//;

function hashOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0').repeat(5);
}

export class DemoGit {
  private commits = new Map<string, Commit>();
  private branchHeads = new Map<string, string>();
  private current = 'main';
  private index: Tree;

  constructor(
    private files: VirtualFiles,
    readonly root: string,
    history: { subject: string; author: string; time: number; tree: Record<string, string> }[],
  ) {
    let parent: string | null = null;
    for (const { subject, author, time, tree } of history) {
      parent = this.record(parent, author, time, subject, new Map(Object.entries(tree))).hash;
    }
    this.branchHeads.set(this.current, parent!);
    this.index = new Map(this.head().tree);
  }

  private record(
    parent: string | null,
    author: string,
    time: number,
    subject: string,
    tree: Tree,
  ): Commit {
    const hash = hashOf(`${parent}|${time}|${subject}|${[...tree].join()}`);
    const commit = { hash, parent, author, time, subject, tree };
    this.commits.set(hash, commit);
    return commit;
  }

  private head(): Commit {
    return this.commits.get(this.branchHeads.get(this.current)!)!;
  }

  private working(): Tree {
    const tree: Tree = new Map();
    for (const path of this.files.below(this.root)) {
      const relative = path.slice(this.root.length + 1);
      if (!IGNORED.test(relative)) tree.set(relative, this.files.read(path).content);
    }
    return tree;
  }

  status(): GitStatus {
    const head = this.head().tree;
    const working = this.working();
    const paths = [...new Set([...head.keys(), ...this.index.keys(), ...working.keys()])].sort();
    const change = (from: string | undefined, to: string | undefined) =>
      from === to ? '.' : from === undefined ? 'A' : to === undefined ? 'D' : 'M';
    const entries: GitEntry[] = [];
    for (const path of paths) {
      const untracked = !head.has(path) && !this.index.has(path);
      const staged = change(head.get(path), this.index.get(path));
      const unstaged = untracked ? '?' : change(this.index.get(path), working.get(path));
      if (staged === '.' && unstaged === '.') continue;
      entries.push({
        path,
        originalPath: null,
        index: staged,
        worktree: unstaged,
        conflicted: false,
        untracked,
      });
    }
    return {
      branch: this.current,
      head: this.head().hash,
      upstream: null,
      ahead: 0,
      behind: 0,
      entries,
      merging: false,
    };
  }

  private copy(paths: string[], from: Tree, to: Tree): void {
    for (const path of paths) {
      const content = from.get(path);
      if (content === undefined) to.delete(path);
      else to.set(path, content);
    }
  }

  stage(paths: string[]): void {
    this.copy(paths, this.working(), this.index);
    this.changedIndex();
  }

  unstage(paths: string[]): void {
    this.copy(paths, this.head().tree, this.index);
    this.changedIndex();
  }

  discard(paths: string[]): void {
    for (const relative of paths) {
      const path = `${this.root}/${relative}`;
      const content = this.index.get(relative);
      if (content === undefined) {
        if (this.files.exists(path)) this.files.remove(path);
      } else {
        this.files.makeDirs(path.slice(0, path.lastIndexOf('/')));
        this.files.write(path, content);
      }
    }
  }

  /** The interface watches files; this makes it read the status again. */
  private changedIndex(): void {
    this.files.listener?.([`${this.root}/.git/index`]);
  }

  commit(message: string, amend: boolean, author = 'You'): void {
    const head = this.head();
    if (!message.trim()) throw new DemoError('git', 'The commit message is empty');
    const same =
      this.index.size === head.tree.size &&
      [...this.index].every(([path, content]) => head.tree.get(path) === content);
    if (same && !amend) throw new DemoError('git', 'Nothing is staged');
    const commit = this.record(
      amend ? head.parent : head.hash,
      author,
      Math.floor(Date.now() / 1000),
      message.trim().split('\n')[0]!,
      new Map(this.index),
    );
    this.branchHeads.set(this.current, commit.hash);
    this.changedIndex();
  }

  private find(revision: string): Commit {
    if (revision === 'HEAD') return this.head();
    const commit = [...this.commits.values()].find((c) => c.hash.startsWith(revision));
    if (!commit) throw new DemoError('git', `Unknown revision ${revision}`);
    return commit;
  }

  /** A file as of `revision`; an empty revision means the index. */
  show(revision: string, path: string): string {
    const tree = revision ? this.find(revision).tree : this.index;
    const content = tree.get(path);
    if (content === undefined) throw new DemoError('git', `${path} is not in that revision`);
    return content;
  }

  private history(from = this.head()): Commit[] {
    const list = [from];
    for (let at = from; at.parent;) list.push((at = this.commits.get(at.parent)!));
    return list;
  }

  private parentTree(commit: Commit): Tree {
    return commit.parent ? this.commits.get(commit.parent)!.tree : new Map();
  }

  log(limit: number, path: string | null): GitCommit[] {
    return this.history()
      .filter((c) => path === null || this.parentTree(c).get(path) !== c.tree.get(path))
      .slice(0, limit)
      .map((c) => ({
        hash: c.hash,
        shortHash: c.hash.slice(0, 7),
        author: c.author,
        email: EMAIL,
        time: c.time,
        subject: c.subject,
        parents: c.parent ? [c.parent] : [],
        refs: [...this.branchHeads]
          .filter(([, hash]) => hash === c.hash)
          .map(([name]) => (name === this.current ? `HEAD -> ${name}` : name))
          .join(', '),
      }));
  }

  commitFiles(revision: string): GitCommitFile[] {
    const commit = this.find(revision);
    const before = this.parentTree(commit);
    return [...new Set([...before.keys(), ...commit.tree.keys()])]
      .sort()
      .filter((path) => before.get(path) !== commit.tree.get(path))
      .map((path) => ({
        path,
        originalPath: null,
        status: !before.has(path) ? 'A' : !commit.tree.has(path) ? 'D' : 'M',
      }));
  }

  branches(): GitBranch[] {
    return [...this.branchHeads.keys()].sort().map((name) => ({
      name,
      current: name === this.current,
      remote: false,
      upstream: null,
    }));
  }

  createBranch(name: string): void {
    if (this.branchHeads.has(name)) throw new DemoError('git', `${name} already exists`);
    if (!/^[\w./-]+$/.test(name)) throw new DemoError('git', `${name} is not a branch name`);
    this.branchHeads.set(name, this.head().hash);
    this.current = name;
    this.changedIndex();
  }

  checkout(name: string): void {
    if (!this.branchHeads.has(name)) throw new DemoError('git', `There is no branch ${name}`);
    if (this.status().entries.length)
      throw new DemoError('git', 'Commit or discard your changes first');
    const before = this.head().tree;
    this.current = name;
    this.index = new Map(this.head().tree);
    this.discard([...new Set([...before.keys(), ...this.index.keys()])]);
    this.changedIndex();
  }

  blame(path: string): BlameLine[] {
    const history = this.history().reverse();
    const working = this.working().get(path) ?? '';
    const lines = working.endsWith('\n') ? working.slice(0, -1) : working;
    return lines.split('\n').map((line, index) => {
      // The oldest commit that already had this line.
      const commit = history.find((c) => c.tree.get(path)?.split('\n').includes(line));
      return {
        line: index + 1,
        shortHash: commit?.hash.slice(0, 7) ?? '0000000',
        author: commit?.author ?? 'You',
        time: commit?.time ?? Math.floor(Date.now() / 1000),
        summary: commit?.subject ?? 'Not committed yet',
        uncommitted: !commit,
      };
    });
  }
}

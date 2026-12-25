/** A small shell for the web demo. It knows a handful of commands and runs JavaScript. */
import { DemoError, parentOf, nameOf, type VirtualFiles } from './files';
import type { DemoGit } from './git';

export interface ShellHost {
  files: VirtualFiles;
  git: DemoGit;
  /** Runs JavaScript away from the page; resolves with what it printed and its exit code. */
  run: (code: string, output: (text: string) => void) => Promise<number>;
  output: (text: string) => void;
  exit: (code: number) => void;
}

/** Programs a web page cannot run, whatever it does. */
const NATIVE = new Set(
  'cargo rustc rustup python python3 pip gcc g++ clang make cmake go java ruby php ssh curl wget vim nano sudo apt brew docker npx pnpm yarn'.split(
    ' ',
  ),
);

const HELP = `This is the demo shell of the website, not your computer's.
  ls, cd, pwd, cat, echo, mkdir, touch, rm, mv, cp, clear
  node <file.js>, npm run <script>
  git status, git log, git add, git commit -m "message"
`;

/** Splits a line into words and the operators ; && > >>, honoring quotes. */
export function words(line: string): (string | { op: string })[] {
  const result: (string | { op: string })[] = [];
  let word: string | null = null;
  let quote = '';
  const end = () => {
    if (word !== null) result.push(word);
    word = null;
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quote) {
      if (c === quote) quote = '';
      else word += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      word ??= '';
    } else if (c === ' ') end();
    else if (c === ';' || c === '>' || (c === '&' && line[i + 1] === '&')) {
      end();
      const op = c !== ';' && line[i + 1] === c ? c + c : c;
      i += op.length - 1;
      result.push({ op });
    } else word = (word ?? '') + c;
  }
  if (quote) throw new DemoError('shell', 'A quote is not closed');
  end();
  return result;
}

export class DemoShell {
  private line = '';
  private cursor = 0;
  private history: string[] = [];
  private back = 0;
  private busy = false;
  private closed = false;

  constructor(
    private host: ShellHost,
    private cwd: string,
  ) {}

  /** An interactive prompt, or one command line after which the shell ends. */
  async start(command?: string): Promise<void> {
    if (command !== undefined) {
      const code = await this.execute(command);
      this.host.exit(code);
      return;
    }
    this.print('Demo shell of the website. Type help for the commands.\n');
    this.prompt();
  }

  private print(text: string): void {
    this.host.output(text.replaceAll('\n', '\r\n'));
  }

  private promptText(): string {
    return `\x1b[35m${nameOf(this.cwd) || '/'}\x1b[0m $ `;
  }

  private prompt(): void {
    this.line = '';
    this.cursor = 0;
    this.host.output(this.promptText());
  }

  private redraw(): void {
    const left = this.line.length - this.cursor;
    this.host.output(`\r\x1b[K${this.promptText()}${this.line}${left ? `\x1b[${left}D` : ''}`);
  }

  async input(data: string): Promise<void> {
    if (this.closed || this.busy) return;
    // Keys arrive one by one; pasted text arrives in one piece.
    // eslint-disable-next-line no-control-regex -- terminal keys start with escape
    for (const key of data.match(/\x1b\[[0-9;]*[A-Za-z~]|[\s\S]/g) ?? []) {
      if (key === '\r' || key === '\n') {
        this.host.output('\r\n');
        const line = this.line.trim();
        if (line) this.history.push(line);
        this.back = 0;
        this.busy = true;
        await this.execute(line);
        this.busy = false;
        if (this.closed) return;
        this.prompt();
      } else if (key === '\x7f') {
        if (!this.cursor) continue;
        this.line = this.line.slice(0, this.cursor - 1) + this.line.slice(this.cursor);
        this.cursor--;
        this.redraw();
      } else if (key === '\x03') {
        this.host.output('^C\r\n');
        this.prompt();
      } else if (key === '\x0c') {
        this.host.output('\x1b[2J\x1b[H');
        this.redraw();
      } else if (key === '\x1b[A' || key === '\x1b[B') {
        this.back = Math.min(
          this.history.length,
          Math.max(0, this.back + (key[2] === 'A' ? 1 : -1)),
        );
        this.line = this.back ? this.history[this.history.length - this.back]! : '';
        this.cursor = this.line.length;
        this.redraw();
      } else if (key === '\x1b[D' || key === '\x1b[C') {
        this.cursor = Math.min(
          this.line.length,
          Math.max(0, this.cursor + (key[2] === 'C' ? 1 : -1)),
        );
        this.redraw();
      } else if (key === '\t') {
        this.complete();
      } else if (key >= ' ' && key.length === 1) {
        this.line = this.line.slice(0, this.cursor) + key + this.line.slice(this.cursor);
        this.cursor++;
        this.redraw();
      }
    }
  }

  private complete(): void {
    const start = this.line.lastIndexOf(' ', this.cursor - 1) + 1;
    const typed = this.line.slice(start, this.cursor);
    const slash = typed.lastIndexOf('/') + 1;
    const directory = this.resolve(typed.slice(0, slash) || '.');
    if (!this.host.files.isDir(directory)) return;
    const found = this.host.files
      .list(directory)
      .filter((entry) => entry.name.startsWith(typed.slice(slash)));
    if (found.length !== 1) return;
    const rest =
      found[0]!.name.slice(typed.length - slash) + (found[0]!.kind === 'dir' ? '/' : ' ');
    this.line = this.line.slice(0, this.cursor) + rest + this.line.slice(this.cursor);
    this.cursor += rest.length;
    this.redraw();
  }

  private resolve(path: string): string {
    const parts = path.startsWith('/') ? [] : this.cwd.split('/').filter(Boolean);
    for (const part of path.split('/')) {
      if (part === '..') parts.pop();
      else if (part && part !== '.') parts.push(part);
    }
    return `/${parts.join('/')}`;
  }

  /** Runs one line and returns the exit code of its last command. */
  async execute(line: string): Promise<number> {
    let code = 0;
    try {
      let command: string[] = [];
      const tokens = [...words(line), { op: ';' }];
      for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i]!;
        if (typeof token === 'string') {
          command.push(token);
          continue;
        }
        if (token.op === '>' || token.op === '>>') {
          const target = tokens[++i];
          if (typeof target !== 'string') throw new DemoError('shell', 'Redirect to which file?');
          let written = '';
          code = await this.one(command, (text) => (written += text));
          const path = this.resolve(target);
          const before =
            token.op === '>>' && this.host.files.isFile(path)
              ? this.host.files.read(path).content
              : '';
          this.host.files.write(path, before + written);
          command = [];
          continue;
        }
        if (command.length) code = await this.one(command, (text) => this.print(text));
        command = [];
        if (token.op === '&&' && code !== 0) break;
      }
    } catch (error) {
      this.print(`${error instanceof Error ? error.message : String(error)}\n`);
      code = 1;
    }
    return code;
  }

  private async one([name, ...args]: string[], out: (text: string) => void): Promise<number> {
    const { files } = this.host;
    const path = (given: string | undefined) => {
      if (given === undefined) throw new DemoError('shell', `${name}: which file?`);
      return this.resolve(given);
    };
    const plain = args.filter((a) => !a.startsWith('-'));
    switch (name) {
      case undefined:
        return 0;
      case 'help':
        out(HELP);
        return 0;
      case 'pwd':
        out(`${this.cwd}\n`);
        return 0;
      case 'cd': {
        const target = this.resolve(plain[0] ?? '/demo/cat-cafe');
        if (!files.isDir(target)) throw new DemoError('shell', `cd: no folder ${plain[0]}`);
        this.cwd = target;
        return 0;
      }
      case 'ls': {
        const hidden = args.some((a) => a.startsWith('-') && a.includes('a'));
        const names = files
          .list(plain[0] ? this.resolve(plain[0]) : this.cwd)
          .filter((entry) => hidden || !entry.name.startsWith('.'))
          .map((entry) => (entry.kind === 'dir' ? `${entry.name}/` : entry.name));
        if (names.length) out(`${names.join('  ')}\n`);
        return 0;
      }
      case 'cat':
        for (const file of plain.length ? plain : [undefined]) out(files.read(path(file)).content);
        return 0;
      case 'echo':
        out(`${args.join(' ')}\n`);
        return 0;
      case 'clear':
        this.host.output('\x1b[2J\x1b[3J\x1b[H');
        return 0;
      case 'mkdir':
        for (const folder of plain) files.createDir(path(folder));
        return 0;
      case 'touch':
        for (const file of plain) if (!files.exists(path(file))) files.createFile(path(file));
        return 0;
      case 'rm':
        for (const file of plain) {
          if (files.isDir(path(file)) && !args.some((a) => a.startsWith('-') && a.includes('r')))
            throw new DemoError('shell', `rm: ${file} is a folder (use rm -r)`);
          files.remove(path(file));
        }
        return 0;
      case 'mv':
      case 'cp': {
        const from = path(plain[0]);
        let to = path(plain[1]);
        if (files.isDir(to)) to = `${to}/${nameOf(from)}`;
        if (name === 'mv') files.rename(from, to);
        else if (files.isFile(from)) {
          files.makeDirs(parentOf(to));
          files.write(to, files.read(from).content);
        } else throw new DemoError('shell', 'cp: only files can be copied here');
        return 0;
      }
      case 'whoami':
        out('a curious cat\n');
        return 0;
      case 'date':
        out(`${new Date().toString()}\n`);
        return 0;
      case 'history':
        out(this.history.map((line, i) => `${i + 1}  ${line}\n`).join(''));
        return 0;
      case 'exit':
        this.closed = true;
        this.host.exit(Number(args[0] ?? 0));
        return Number(args[0] ?? 0);
      case 'git':
        return this.git(args, out);
      case 'node': {
        const code = args[0] === '-e' ? (args[1] ?? '') : files.read(path(args[0])).content;
        return this.host.run(code, out);
      }
      case 'npm': {
        const manifest = `${this.cwd}/package.json`;
        const scripts = files.isFile(manifest)
          ? (JSON.parse(files.read(manifest).content) as { scripts?: Record<string, string> })
              .scripts
          : undefined;
        const script = args[0] === 'run' ? scripts?.[args[1] ?? ''] : undefined;
        if (script) return this.execute(script);
        out('The demo only runs scripts that are in package.json: npm run <name>\n');
        return 1;
      }
      default:
        out(
          NATIVE.has(name)
            ? `${name} needs the desktop app: there the terminal is your computer's own shell.\n`
            : `${name}: not a command of the demo shell. Type help.\n`,
        );
        return 127;
    }
  }

  private git([command, ...args]: string[], out: (text: string) => void): number {
    const { git } = this.host;
    switch (command) {
      case 'status': {
        const status = git.status();
        out(`On branch ${status.branch}\n`);
        for (const entry of status.entries) {
          const mark = entry.untracked ? '??' : `${entry.index}${entry.worktree}`;
          out(`${mark.replaceAll('.', ' ')} ${entry.path}\n`);
        }
        if (!status.entries.length) out('nothing to commit, working tree clean\n');
        return 0;
      }
      case 'log':
        for (const c of git.log(20, null)) out(`${c.shortHash} ${c.subject} (${c.author})\n`);
        return 0;
      case 'add': {
        const all = git.status().entries.map((e) => e.path);
        const chosen = args.some((a) => a === '.' || a === '-A')
          ? all
          : all.filter((p) => args.some((a) => `${this.cwd}/${a}`.endsWith(`/${p}`)));
        git.stage(chosen);
        return 0;
      }
      case 'commit': {
        const at = args.indexOf('-m');
        git.commit(at >= 0 ? (args[at + 1] ?? '') : '', false);
        out('committed\n');
        return 0;
      }
      case 'branch':
        for (const b of git.branches()) out(`${b.current ? '*' : ' '} ${b.name}\n`);
        return 0;
      default:
        out('The demo knows git status, log, add, commit and branch.\n');
        return 1;
    }
  }
}

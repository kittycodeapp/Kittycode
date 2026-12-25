/** The made-up computer behind the demo on the website. */
import { describe, expect, it } from 'vitest';
import { VirtualFiles } from '../src/demo/files';
import { DemoGit } from '../src/demo/git';
import { fromAddress, themeSettings } from '../src/demo/page';
import { fuzzy, included, searchPattern, searchText } from '../src/demo/search';
import { DemoShell, words } from '../src/demo/shell';

const ROOT = '/demo/project';
const TREE = { 'a.txt': 'one\n', 'src/b.txt': 'two\n' };

function computer() {
  const files = new VirtualFiles(ROOT, TREE);
  const git = new DemoGit(files, ROOT, [{ subject: 'start', author: 'A', time: 1, tree: TREE }]);
  let printed = '';
  const shell = new DemoShell(
    {
      files,
      git,
      run: async (code, output) => {
        output(`ran ${code.trim()}\n`);
        return 0;
      },
      output: (text) => (printed += text),
      exit: () => {},
    },
    ROOT,
  );
  const run = async (line: string) => {
    printed = '';
    const code = await shell.execute(line);
    return { code, printed: printed.replaceAll('\r\n', '\n') };
  };
  return { files, git, shell, run, screen: () => printed };
}

describe('demo git', () => {
  it('tracks a change through staging and committing', () => {
    const { files, git } = computer();
    expect(git.status().entries).toEqual([]);
    files.write(`${ROOT}/a.txt`, 'changed\n');
    expect(git.status().entries).toMatchObject([{ path: 'a.txt' }]);
    git.stage(['a.txt']);
    git.commit('change a', false);
    expect(git.status().entries).toEqual([]);
    expect(git.log(10, null).map((c) => c.subject)).toEqual(['change a', 'start']);
  });

  it('discards a change', () => {
    const { files, git } = computer();
    files.write(`${ROOT}/a.txt`, 'changed\n');
    git.discard(['a.txt']);
    expect(files.read(`${ROOT}/a.txt`).content).toBe('one\n');
  });
});

describe('demo shell', () => {
  it('splits words and operators', () => {
    expect(words('echo "a b" > c && ls')).toEqual([
      'echo',
      'a b',
      { op: '>' },
      'c',
      { op: '&&' },
      'ls',
    ]);
  });

  it('writes and reads files', async () => {
    const { files, run } = computer();
    await run('echo purr > src/c.txt');
    expect(files.read(`${ROOT}/src/c.txt`).content).toBe('purr\n');
    expect((await run('cd src && cat c.txt')).printed).toBe('purr\n');
  });

  it('runs JavaScript files', async () => {
    const { files, run } = computer();
    files.write(`${ROOT}/x.js`, 'console.log(1)\n');
    expect((await run('node x.js')).printed).toBe('ran console.log(1)\n');
  });

  it('says which programs need the app', async () => {
    const result = await computer().run('cargo build');
    expect(result.code).not.toBe(0);
    expect(result.printed).toContain('desktop app');
  });

  it('completes names and recalls lines as they are typed', async () => {
    const { shell, screen } = computer();
    await shell.input('cat sr\tb.txt\r');
    expect(screen()).toContain('two');
    await shell.input('\x1b[A');
    expect(screen().endsWith('cat src/b.txt')).toBe(true);
  });
});

describe('demo search', () => {
  it('finds whole words and reports their places', () => {
    const pattern = searchPattern('cat', {
      caseSensitive: false,
      wholeWord: true,
      regex: false,
    } as Parameters<typeof searchPattern>[1]);
    expect(searchText('Cat cats\nbobcat cat', pattern)).toMatchObject([
      { line: 1, column: 1 },
      { line: 2, column: 8 },
    ]);
  });

  it('applies include and exclude globs', () => {
    expect(included('src/b.txt', ['src'], [])).toBe(true);
    expect(included('src/b.txt', ['*.md'], [])).toBe(false);
    expect(included('src/b.txt', [], ['**/*.txt'])).toBe(false);
  });

  it('matches letters in order', () => {
    expect(fuzzy('mrs', 'src/main.rs')).not.toBeNull();
    expect(fuzzy('xyz', 'src/main.rs')).toBeNull();
  });
});

describe('what the website tells the demo', () => {
  it('reads the choice from the address', () => {
    const address = fromAddress('?theme=liquid-glass&glass=pink&strength=80&asking=1');
    expect(themeSettings(address)).toEqual({
      'workbench.colorTheme': 'liquid-glass',
      'workbench.liquidGlass.color': 'pink',
      'workbench.liquidGlass.strength': 80,
    });
    expect(address.asking).toBe(true);
  });

  it('leaves everything it was not told as it is', () => {
    expect(themeSettings(fromAddress(''))).toEqual({});
    expect(fromAddress('').asking).toBe(false);
    expect(themeSettings(fromAddress('?theme=ocean&strength=lots'))).toEqual({
      'workbench.colorTheme': 'ocean',
    });
    expect(themeSettings({ theme: 7, glass: { color: null, strength: '80' } })).toEqual({});
  });
});

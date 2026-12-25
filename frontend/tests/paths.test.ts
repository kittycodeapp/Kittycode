import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defaultConfigurations } from '../src/debug/config';
import { setOs } from '../src/lib/os';
import {
  dirname,
  fromNative,
  invalidName,
  isAbsolute,
  isInside,
  join,
  relativeTo,
  toNative,
  uriPath,
} from '../src/lib/paths';
import { commandLine, parseTasksFile, quote } from '../src/tasks/config';

describe('paths on Windows', () => {
  beforeAll(() => setOs('windows'));
  afterAll(() => setOs('linux'));

  it('takes system paths into the form of the interface', () => {
    expect(fromNative('c:\\Users\\Ada\\a.rs')).toBe('C:/Users/Ada/a.rs');
    expect(fromNative('\\\\?\\C:\\work')).toBe('C:/work');
    expect(fromNative('\\\\?\\UNC\\server\\share\\x')).toBe('//server/share/x');
    expect(toNative('C:/work/a.rs')).toBe('C:\\work\\a.rs');
  });

  it('keeps the root of a drive whole', () => {
    expect(dirname('C:/work')).toBe('C:/');
    expect(dirname('C:/work/a')).toBe('C:/work');
    expect(join('C:/', 'work')).toBe('C:/work');
    expect(isInside('C:/work', 'C:/')).toBe(true);
    expect(relativeTo('C:/work/a', ['C:/'])).toBe('work/a');
    expect(isAbsolute('D:/x')).toBe(true);
    expect(isAbsolute('x/y')).toBe(false);
  });

  it('reads the path out of a file URI', () => {
    // What `monaco.Uri.parse('file:///c%3A/work/a.rs')` holds.
    expect(uriPath({ path: '/c:/work/a.rs' })).toBe('C:/work/a.rs');
    expect(uriPath({ path: '/share/x', authority: 'server' })).toBe('//server/share/x');
  });

  it('refuses names Windows cannot create', () => {
    for (const name of ['a:b', 'what?', 'back\\slash', 'dot.', 'space ', 'con', 'LPT1.txt'])
      expect(invalidName(name), name).not.toBeNull();
    expect(invalidName('src/main.rs')).toBeNull();
    expect(invalidName('console.log.txt')).toBeNull();
  });

  it('offers debug configurations that can exist on Windows', () => {
    const [cargo, c] = defaultConfigurations({
      cargoToml: '[package]\nname = "demo"\n',
      activeFile: 'C:/work/a.c',
    });
    expect(cargo!.program).toBe('${workspaceFolder}/target/debug/demo.exe');
    expect(c!.preLaunchCommand).toContain('clang -g -O0 -o "${fileDirname}/');
    expect(c!.program).toBe('${fileDirname}/${fileBasenameNoExtension}.exe');
  });

  it('quotes task lines for PowerShell', () => {
    expect(quote('build')).toBe('build');
    expect(quote('--release')).toBe('--release');
    expect(quote('-Dfoo.bar=1')).toBe("'-Dfoo.bar=1'");
    expect(quote('@args')).toBe("'@args'");
    expect(quote("it's $x")).toBe("'it''s $x'");
    const [task] = parseTasksFile(
      `{"tasks":[{"label":"t","type":"process","command":"C:/Program Files/x.exe","args":["a b"],
        "windows":{"options":{"cwd":"D:/out"}}}]}`,
      'other',
    );
    const line = commandLine(task!, { workspaceFolder: 'C:/work', file: null });
    expect(line.line).toBe("& 'C:/Program Files/x.exe' 'a b'");
    expect(line.cwd).toBe('D:/out');
  });
});

/** The shells the terminal uses on Windows; present there and in some other places. */
const powershell = ['pwsh', 'powershell'].find((shell) => {
  try {
    execFileSync(shell, ['-NoProfile', '-Command', 'exit 0'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
});

describe.skipIf(!powershell)('quoting against a real PowerShell', () => {
  beforeAll(() => setOs('windows'));
  afterAll(() => setOs('linux'));

  it('passes every word on unchanged', { timeout: 60_000 }, () => {
    const words = [
      'plain',
      'two words',
      "it's",
      '$env:X',
      'a;b',
      '*',
      '(x)',
      '{y}',
      '#c',
      '@a',
      '&',
    ];
    const directory = mkdtempSync(path.join(tmpdir(), 'kittycode-quote-'));
    const script = 'console.log(JSON.stringify(process.argv.slice(2)))';
    writeFileSync(path.join(directory, 'args.cjs'), script);
    const line = ['node', path.join(directory, 'args.cjs'), ...words].map(quote).join(' ');
    const output = execFileSync(powershell!, ['-NoProfile', '-Command', `& ${line}`]);
    expect(JSON.parse(output.toString())).toEqual(words);
    rmSync(directory, { recursive: true });
  });
});

describe('paths elsewhere', () => {
  it('leaves backslashes alone, which are ordinary characters there', () => {
    expect(fromNative('/tmp/a\\b')).toBe('/tmp/a\\b');
    expect(dirname('/a')).toBe('/');
    expect(isAbsolute('C:/x')).toBe(false);
  });
});

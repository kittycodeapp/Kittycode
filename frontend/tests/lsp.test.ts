/** The language client against the real language servers installed on this machine. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Diagnostic, Hover, Location, WorkspaceEdit } from 'vscode-languageserver-protocol';
import { LanguageClient } from '../src/lsp/client';
import { processTransport } from './helpers/process-transport';

const installed = (program: string) => {
  try {
    execFileSync('which', [program], { stdio: 'ignore' });
    // rustup puts a stand-in on the PATH that fails when the component is not installed.
    if (program === 'rust-analyzer') execFileSync(program, ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

const until = async <T>(check: () => Promise<T | undefined> | T | undefined, what: string) => {
  const end = Date.now() + 60_000;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 200));
  }
};

interface Case {
  name: string;
  command: string;
  args: string[];
  languageId: string;
  files: Record<string, string>;
  main: string;
  /** Position of a call to `greet`, and of its definition. */
  call: { line: number; character: number };
  definitionLine: number;
}

const CASES: Case[] = [
  {
    name: 'rust-analyzer',
    command: 'rust-analyzer',
    args: [],
    languageId: 'rust',
    files: {
      'Cargo.toml': '[package]\nname = "demo"\nversion = "0.1.0"\nedition = "2024"\n',
      'src/main.rs':
        'fn greet(name: &str) -> String {\n    format!("hello {name}")\n}\n\nfn main() {\n    let text: u32 = greet("cat");\n    println!("{text}");\n}\n',
    },
    main: 'src/main.rs',
    call: { line: 5, character: 21 },
    definitionLine: 0,
  },
  {
    name: 'TypeScript',
    command: 'typescript-language-server',
    args: ['--stdio'],
    languageId: 'typescript',
    files: {
      'tsconfig.json': '{"compilerOptions":{"strict":true}}',
      'main.ts':
        'function greet(name: string): string {\n  return `hello ${name}`;\n}\n\nconst text: number = greet("cat");\nconsole.log(text);\n',
    },
    main: 'main.ts',
    call: { line: 4, character: 22 },
    definitionLine: 0,
  },
  {
    name: 'Pyright',
    command: 'pyright-langserver',
    args: ['--stdio'],
    languageId: 'python',
    files: {
      'main.py':
        'def greet(name: str) -> str:\n    return f"hello {name}"\n\n\ntext: int = greet("cat")\nprint(text)\n',
    },
    main: 'main.py',
    call: { line: 4, character: 13 },
    definitionLine: 0,
  },
];

/** Servers write addresses their own way; rust-analyzer, for one, lowers the drive letter. */
const comparable = (address: string) =>
  decodeURIComponent(address).replace(/^file:\/\/\/[A-Z]:/, (start) => start.toLowerCase());

describe.each(CASES)('$name', (server) => {
  describe.skipIf(!installed(server.command))('with the real server', () => {
    let root: string;
    let client: LanguageClient;
    let uri: string;
    const diagnostics = new Map<string, Diagnostic[]>();
    const source = server.files[server.main]!;

    beforeAll(async () => {
      root = mkdtempSync(join(tmpdir(), 'purrsmith-lsp-'));
      for (const [name, content] of Object.entries(server.files)) {
        mkdirSync(dirname(join(root, name)), { recursive: true });
        writeFileSync(join(root, name), content);
      }
      uri = pathToFileURL(join(root, server.main)).href;
      client = new LanguageClient(processTransport(server.command, server.args, root), {
        folders: [{ uri: pathToFileURL(root).href, name: 'demo' }],
        handlers: {
          diagnostics: (file, list) => diagnostics.set(comparable(file), list),
        },
      });
      await client.start();
      client.didOpen(uri, server.languageId, 1, source);
    }, 90_000);

    afterAll(async () => {
      await client?.stop();
      // Windows keeps a folder locked until the server's process is really gone.
      rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
    });

    const at = () => ({ textDocument: { uri }, position: server.call });

    it('reports the type error', async () => {
      const found = await until(
        () => diagnostics.get(comparable(uri))?.find((d) => d.severity === 1),
        'diagnostics',
      );
      expect(JSON.stringify(found.message).toLowerCase()).toMatch(/type|expected|assignable/);
    }, 90_000);

    it('answers hover, definition and references', async () => {
      const hover = await until(async () => {
        const result = await client.request<Hover | null>('textDocument/hover', at());
        return result ?? undefined;
      }, 'hover');
      expect(JSON.stringify(hover.contents)).toContain('greet');

      const definition = await client.request<unknown>('textDocument/definition', at());
      const target = (Array.isArray(definition) ? definition[0] : definition) as {
        range?: Location['range'];
        targetSelectionRange?: Location['range'];
      };
      expect((target.targetSelectionRange ?? target.range)!.start.line).toBe(server.definitionLine);

      const references = await client.request<Location[]>('textDocument/references', {
        ...at(),
        context: { includeDeclaration: true },
      });
      expect(references).toHaveLength(2);
    }, 60_000);

    it('completes', async () => {
      const result = await client.request<unknown>('textDocument/completion', {
        ...at(),
        position: { line: server.call.line, character: server.call.character + 2 },
      });
      const items = (Array.isArray(result) ? result : (result as { items: unknown[] }).items) as {
        label: string;
      }[];
      expect(items.some((item) => item.label.startsWith('greet'))).toBe(true);
    }, 60_000);

    it('renames after an incremental edit', async () => {
      // Inserting a blank line first shifts everything, which the server must follow.
      client.didChange(
        uri,
        2,
        [
          {
            range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
            text: '\n',
          },
        ],
        () => `\n${source}`,
      );
      const edit = await until(async () => {
        const result = await client.request<WorkspaceEdit | null>('textDocument/rename', {
          textDocument: { uri },
          position: { line: server.call.line + 1, character: server.call.character },
          newName: 'welcome',
        });
        return result ?? undefined;
      }, 'rename');
      const edits = edit.documentChanges
        ? edit.documentChanges.flatMap((c) => ('edits' in c ? c.edits : []))
        : Object.values(edit.changes ?? {}).flat();
      expect(edits).toHaveLength(2);
      expect(edits.map((e) => ('range' in e ? e.range.start.line : -1)).sort()).toEqual(
        [server.definitionLine + 1, server.call.line + 1].sort(),
      );
    }, 60_000);
  });
});

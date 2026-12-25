/** What the Extensions view makes of the installed list and the marketplace's. */
import { describe, expect, it } from 'vitest';
import { isNewer, items, matches, publisherName, publisherUrl } from '../src/extensions/listing';
import type { InstalledExtension, MarketListed } from '../src/ipc';
import { parseInline, parseMarkdown } from '../src/lib/markdown';

const installed = (id: string, version: string): InstalledExtension => ({
  id,
  manifest: {
    name: id.split('.')[1]!,
    publisher: id.split('.')[0]!,
    version,
    displayName: id,
    description: '',
    license: 'MIT',
    main: null,
    permissions: [],
    contributes: null,
    engines: { kittycode: '*' },
  } as InstalledExtension['manifest'],
  enabled: true,
  needsApproval: false,
});

const offered = (id: string, version: string, downloads: number | null = 0): MarketListed => ({
  entry: {
    id,
    publisher: id.split('.')[0]!,
    displayName: id,
    description: 'Sorts lines',
    version,
    license: 'MIT',
    permissions: [],
    sha256: '',
  },
  downloads,
});

describe('the list of extensions', () => {
  it('compares versions by their numbers', () => {
    expect(isNewer('1.10.0', '1.9.0')).toBe(true);
    expect(isNewer('1.0.0', '1.0.0')).toBe(false);
    expect(isNewer('1.0.0', '2.0.0')).toBe(false);
    expect(isNewer('1.0.0', '1.0.0-beta')).toBe(true);
    expect(isNewer('1.0.0-beta', '1.0.0')).toBe(false);
  });

  it('shows each extension once, installed ones first', () => {
    const list = items(
      [installed('a.one', '1.0.0'), installed('a.local', '1.0.0')],
      [offered('a.one', '1.1.0', 4), offered('a.rare', '1.0.0', 1), offered('a.often', '1.0.0', 9)],
    );
    expect(list.map((item) => item.id)).toEqual(['a.one', 'a.local', 'a.often', 'a.rare']);
    const [one, local, often] = list;
    expect(one).toMatchObject({ version: '1.0.0', update: '1.1.0', downloads: 4, listed: true });
    expect(local).toMatchObject({ update: null, downloads: null, listed: false });
    expect(often!.installed).toBeNull();
  });

  it('offers no update to an older or the same version', () => {
    const list = items(
      [installed('a.one', '2.0.0'), installed('a.two', '1.0.0')],
      [offered('a.one', '1.0.0'), offered('a.two', '1.0.0')],
    );
    expect(list.map((item) => item.update)).toEqual([null, null]);
  });

  it('searches names and descriptions for every word', () => {
    const [item] = items([], [offered('a.one', '1.0.0')]);
    expect(matches(item!, '')).toBe(true);
    expect(matches(item!, 'LINES a.one')).toBe(true);
    expect(matches(item!, 'lines theme')).toBe(false);
  });

  it('links a publisher only where the marketplace vouches for the name', () => {
    const list = items([installed('somebody.local', '1.0.0')], [offered('kittycode.one', '1.0.0')]);
    expect(list.map(publisherUrl)).toEqual([null, 'https://github.com/kittycodeapp']);
    expect(publisherName('kittycode')).toBe('KittyCode');
    expect(publisherName('scalelol')).toBe('scalelol');
  });
});

describe('a README of a stranger', () => {
  it('reads headings, paragraphs, lists and code', () => {
    const blocks = parseMarkdown(
      '# Title\n\nOne\ntwo.\n\n- first\n  goes on\n- second\n\n1. then\n\n```js\n<b>x</b>\n```\n',
    );
    expect(blocks.map((block) => block.type)).toEqual([
      'heading',
      'paragraph',
      'list',
      'list',
      'code',
    ]);
    expect(blocks[1]).toEqual({
      type: 'paragraph',
      content: [{ type: 'text', text: 'One two.' }],
    });
    expect(blocks[2]).toMatchObject({ ordered: false, items: [[{ text: 'first goes on' }], [{}]] });
    expect(blocks[4]).toEqual({ type: 'code', text: '<b>x</b>' });
  });

  it('keeps markup as text and follows only https links', () => {
    expect(parseInline('<img src=x onerror=alert(1)>')).toEqual([
      { type: 'text', text: '<img src=x onerror=alert(1)>' },
    ]);
    expect(parseInline('[a](javascript:alert) [b](file:///etc) ![c](https://x/y.png)')).toEqual([
      { type: 'text', text: 'a b c' },
    ]);
    expect(parseInline('[site](https://example.com)')).toEqual([
      { type: 'link', href: 'https://example.com', children: [{ type: 'text', text: 'site' }] },
    ]);
  });

  it('is not kept busy by a file made for that', () => {
    const hostile = ['<!--', '[a](', '![', '`', '**a', '# a' + ' '.repeat(100)].map((piece) =>
      piece.repeat(Math.ceil(200_000 / piece.length)),
    );
    const started = performance.now();
    for (const text of hostile) parseMarkdown(text);
    parseMarkdown(`# a${' '.repeat(200_000)}x`);
    expect(performance.now() - started).toBeLessThan(5000);
  });

  it('drops the closing marks of a heading', () => {
    expect(parseMarkdown('## Use C# ##')).toEqual([
      { type: 'heading', level: 2, content: [{ type: 'text', text: 'Use C#' }] },
    ]);
  });
});

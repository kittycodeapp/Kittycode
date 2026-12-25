import { describe as suite, expect, it } from 'vitest';
import { describe } from '../src/presence/describe';

const file = {
  path: '/home/cat/notes/src/main.rs',
  language: 'rust',
  languageName: 'Rust',
  line: 3,
  lines: 20,
};
const shown = {
  roots: ['/home/cat/cafe', '/home/cat/notes'],
  showFolder: true,
  theme: 'sakura',
  file,
};

suite('what Discord gets to see', () => {
  it('names the folder of the open file, never its path or name', () => {
    const editing = describe(shown);
    expect(editing).toEqual({
      folder: 'notes',
      theme: 'sakura',
      file: { language: 'rust', languageName: 'Rust', line: 3, lines: 20 },
    });
    expect(JSON.stringify(editing)).not.toMatch(/main\.rs|home/);
  });

  it('can keep the folder name to itself and copes without a file', () => {
    expect(describe({ ...shown, showFolder: false }).folder).toBeNull();
    expect(describe({ ...shown, file: null })).toMatchObject({ folder: 'cafe', file: null });
    expect(describe({ ...shown, roots: [], file: null }).folder).toBeNull();
  });

  it('uses the default logos for a theme that has none', () => {
    expect(describe({ ...shown, theme: 'sunrise' }).theme).toBe('glass-pink');
  });

  it('borrows the nearest pictures for themes that have none of their own', () => {
    expect(describe({ ...shown, theme: 'ocean' }).theme).toBe('black');
    expect(describe({ ...shown, theme: 'liquid-glass', glassColor: 'purple' }).theme).toBe(
      'purple',
    );
    expect(describe({ ...shown, theme: 'liquid-glass', glassColor: 'clear' }).theme).toBe(
      'mono-glass',
    );
  });
});

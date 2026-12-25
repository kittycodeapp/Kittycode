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
  showFileName: true,
  theme: 'sakura',
  errors: 2,
  file,
};

suite('what Discord gets to see', () => {
  it('names the open file and its folder, never a path', () => {
    const editing = describe(shown);
    expect(editing).toEqual({
      folder: 'notes',
      theme: 'sakura',
      errors: 2,
      file: { name: 'main.rs', language: 'rust', languageName: 'Rust', line: 3, lines: 20 },
    });
    expect(JSON.stringify(editing)).not.toMatch(/home|src/);
  });

  it('can keep the file name and the errors to itself', () => {
    const editing = describe({ ...shown, showFileName: false, errors: null });
    expect(editing.file?.name).toBeNull();
    expect(editing.errors).toBeNull();
    expect(JSON.stringify(editing)).not.toMatch(/main\.rs/);
    // An untitled file has no name to show.
    expect(describe({ ...shown, file: { ...file, path: null } }).file?.name).toBeNull();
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

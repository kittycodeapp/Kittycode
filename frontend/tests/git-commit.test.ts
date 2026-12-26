import { describe, expect, it, vi } from 'vitest';
import { commit } from '../src/git/actions';
import { useGit } from '../src/git/store';

const changed = (index: string, worktree: string) => ({
  branch: 'main',
  head: 'abc',
  upstream: null,
  ahead: 0,
  behind: 0,
  merging: false,
  entries: [
    {
      path: 'src/main.rs',
      originalPath: null,
      index,
      worktree,
      untracked: false,
      conflicted: false,
    },
  ],
});

const backend = vi.hoisted(() => ({ commit: vi.fn(async () => ''), confirm: vi.fn() }));
vi.mock('../src/ipc', () => ({
  api: {
    git: {
      root: async () => '/repo',
      // What Git says now: the change is staged.
      status: async () => changed('M', '.'),
      commit: backend.commit,
    },
  },
}));
vi.mock('../src/state/ui', () => ({
  confirm: backend.confirm,
  notify: vi.fn(),
  prompt: vi.fn(),
  quickPick: vi.fn(),
  reportError: vi.fn(),
}));
vi.mock('../src/editor/actions', () => ({ openDiff: vi.fn(), openFile: vi.fn() }));
vi.mock('../src/editor/documents', () => ({
  allDocuments: () => [],
  isDirty: () => false,
  openDocument: vi.fn(),
}));
vi.mock('../src/editor/languages', () => ({ languageFor: vi.fn() }));
vi.mock('../src/settings/store', () => ({ setting: { boolean: () => true, string: () => '' } }));

describe('commit', () => {
  it('goes by what Git says now, not by the status shown before the change was staged', async () => {
    useGit.setState({ root: '/repo', top: '/repo', status: changed('.', 'M') });
    expect(await commit('Rename naps to snoozes', false)).toBe(true);
    expect(backend.confirm).not.toHaveBeenCalled();
    expect(backend.commit).toHaveBeenCalledWith('/repo', 'Rename naps to snoozes', false);
  });
});

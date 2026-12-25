import { describe, expect, it } from 'vitest';
import { AGENTS, AGENTS_EXTENSION, commandLine, enabledIn } from '../src/agents/catalog';
import { mergeLayout } from '../src/state/layout';

describe('the agents', () => {
  it('quotes the program for each shell', () => {
    expect(commandLine("/home/o'brien/bin/claude", ['auth', 'login'], false, '/a b:/c')).toBe(
      `/usr/bin/env PATH='/a b:/c':"$PATH" '/home/o'\\''brien/bin/claude' auth login`,
    );
    expect(commandLine("C:\\Users\\O'Brien\\npm\\codex.cmd", ['login'], true, 'C:\\x')).toBe(
      `& 'C:\\Users\\O''Brien\\npm\\codex.cmd' login`,
    );
  });

  it('downloads installers over HTTPS only', () => {
    for (const { install } of AGENTS)
      for (const command of [install.unix, install.windows]) {
        expect(command).not.toContain('http://');
        if (command.includes('|')) expect(command).toContain('https://');
      }
  });

  it('is switched on by one extension, by its exact id', () => {
    const installed = (id: string, enabled: boolean) => [{ id, enabled }];
    expect(enabledIn(installed(AGENTS_EXTENSION, true))).toBe(true);
    expect(enabledIn(installed(AGENTS_EXTENSION, false))).toBe(false);
    expect(enabledIn(installed('someone.ai-agents', true))).toBe(false);
    expect(enabledIn([])).toBe(false);
  });

  it('adds its view to a layout saved before it existed', () => {
    const layout = mergeLayout({
      views: { sidebar: ['search', 'explorer'], panel: ['terminal'] },
      size: { sidebar: 300 },
    });
    expect(layout.views.sidebar).toContain('agents');
    expect(layout.views.sidebar.slice(0, 2)).toEqual(['search', 'explorer']);
    expect(layout.size).toMatchObject({ sidebar: 300, agents: 440 });
  });
});

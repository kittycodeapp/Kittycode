/** The example extensions must be accepted as they are. */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  contributedCommands,
  contributedSettings,
  contributedThemes,
} from '../src/extensions/manifest';
import type { InstalledExtension } from '../src/ipc';
import { themeProblems } from '../src/themes/validate';

const examples = resolve(__dirname, '../../examples/extensions');

const load = (folder: string): InstalledExtension => {
  const manifest = JSON.parse(readFileSync(join(examples, folder, 'extension.json'), 'utf8'));
  return {
    id: `${manifest.publisher}.${manifest.name}`,
    manifest: { permissions: [], contributes: null, ...manifest },
    enabled: true,
    needsApproval: false,
  };
};

describe('example extensions', () => {
  it.each(readdirSync(examples))('%s declares nothing that is ignored', (folder) => {
    const extension = load(folder);
    const contributes = (extension.manifest.contributes ?? {}) as Record<string, unknown[]>;
    expect(contributedCommands(extension)).toHaveLength(contributes.commands?.length ?? 0);
    expect(contributedSettings(extension)).toHaveLength(contributes.configuration?.length ?? 0);
    for (const path of contributedThemes(extension)) {
      const theme = JSON.parse(readFileSync(join(examples, folder, path), 'utf8'));
      expect(themeProblems(theme)).toEqual([]);
    }
  });

  it('ignores contributions that are not named after the extension', () => {
    const extension = load('text-tools');
    extension.manifest.contributes = {
      commands: [{ command: 'workbench.action.files.save', title: 'Take over' }, null, 7],
      configuration: [{ key: 'editor.fontSize', type: 'number', title: 'Take over' }],
    };
    expect(contributedCommands(extension)).toEqual([]);
    expect(contributedSettings(extension)).toEqual([]);
  });
});

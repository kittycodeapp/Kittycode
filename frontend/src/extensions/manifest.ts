/** What an extension declares in `contributes`, read defensively: it is outside input. */
import type { InstalledExtension, Permission } from '../ipc';
import type { SettingDefinition, SettingValue } from '../settings/schema';

export const PERMISSIONS: Record<Permission, string> = {
  'workspace.read': 'Read files in the open folder',
  'workspace.write': 'Create and change files in the open folder, except Git and editor settings',
  'editor.read': 'Read the file you are editing and learn when files are saved',
  'editor.write': 'Change the text of files of the open folder in the editor',
  notifications: 'Show notifications',
};

export interface ContributedCommand {
  command: string;
  title: string;
  category?: string;
}

const list = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value)
    ? value.filter((v): v is Record<string, unknown> => !!v && typeof v === 'object')
    : [];

/** Commands must be named after their extension, so that none can stand in for another. */
export function contributedCommands(extension: InstalledExtension): ContributedCommand[] {
  return list(extension.manifest.contributes?.commands).flatMap(({ command, title, category }) =>
    typeof command === 'string' &&
    command.startsWith(`${extension.id}.`) &&
    typeof title === 'string'
      ? [{ command, title, category: typeof category === 'string' ? category : undefined }]
      : [],
  );
}

export function contributedThemes(extension: InstalledExtension): string[] {
  return list(extension.manifest.contributes?.themes).flatMap(({ path }) =>
    typeof path === 'string' ? [path] : [],
  );
}

const TYPES = { boolean: false, number: 0, string: '' } as const;

export function contributedSettings(extension: InstalledExtension): SettingDefinition[] {
  return list(extension.manifest.contributes?.configuration).flatMap((entry) => {
    const { key, type, title, description } = entry;
    if (typeof key !== 'string' || !key.startsWith(`${extension.id}.`)) return [];
    if (typeof title !== 'string' || !(String(type) in TYPES)) return [];
    const kind = type as keyof typeof TYPES;
    const fallback = typeof entry.default === kind ? (entry.default as SettingValue) : TYPES[kind];
    const options = Array.isArray(entry.options)
      ? entry.options
          .filter((o): o is string => typeof o === 'string')
          .map((o) => ({ value: o, label: o }))
      : undefined;
    return [
      {
        key,
        category: 'Extensions' as const,
        title: `${extension.manifest.displayName}: ${title}`,
        description: typeof description === 'string' ? description : undefined,
        default: fallback,
        options: kind === 'string' && options?.length ? options : undefined,
      },
    ];
  });
}

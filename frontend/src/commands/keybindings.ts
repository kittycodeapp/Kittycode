/** Merging default and user bindings, resolving key presses and detecting conflicts. */
import { parseBinding, type Platform } from './keys';

export type When = 'editor' | 'terminal' | 'explorer' | 'debugging' | 'notDebugging';

export interface Binding {
  key: string;
  command: string;
  when?: When;
}

export type KeyContext = Record<'editor' | 'terminal' | 'explorer' | 'debugging', boolean>;

export interface Keymap {
  bindings: Binding[];
  /** Default bindings the user removed; pressing them must not reach the editor either. */
  removed: Binding[];
}

/**
 * User entries are applied in order on top of the defaults. A command prefixed with `-` removes
 * that binding, as in VS Code's keybindings.json.
 */
export function buildKeymap(defaults: Binding[], user: Binding[], platform: Platform): Keymap {
  const canonical = (binding: Binding): Binding[] => {
    const key = parseBinding(binding.key, platform);
    return key ? [{ ...binding, key }] : [];
  };
  let bindings = defaults.flatMap(canonical);
  const removed: Binding[] = [];
  for (const entry of user) {
    const [parsed] = canonical(entry);
    if (!parsed) continue;
    if (parsed.command.startsWith('-')) {
      const command = parsed.command.slice(1);
      const matches = (b: Binding) => b.command === command && b.key === parsed.key;
      removed.push(...bindings.filter(matches));
      bindings = bindings.filter((b) => !matches(b));
    } else {
      bindings.push(parsed);
    }
  }
  return { bindings, removed };
}

function applies(when: When | undefined, context: KeyContext): boolean {
  switch (when) {
    case undefined:
      return true;
    case 'notDebugging':
      return !context.debugging;
    default:
      return context[when];
  }
}

export type Resolution =
  | { type: 'run'; command: string }
  | { type: 'pending'; prefix: string }
  | { type: 'swallow' }
  | { type: 'pass' };

export function resolveKey(
  keymap: Keymap,
  chords: string[],
  context: KeyContext,
  prefix: string | null,
): Resolution {
  const keys = chords.map((chord) => (prefix ? `${prefix} ${chord}` : chord));
  for (const key of keys) {
    const matching = keymap.bindings.filter((b) => b.key === key && applies(b.when, context));
    // A context specific binding beats a global one; later entries (the user's) beat earlier.
    const best = matching.filter((b) => b.when).at(-1) ?? matching.at(-1);
    if (best) return { type: 'run', command: best.command };
  }
  if (!prefix) {
    for (const key of keys) {
      if (keymap.bindings.some((b) => b.key.startsWith(`${key} `) && applies(b.when, context)))
        return { type: 'pending', prefix: key };
    }
    if (keys.some((key) => keymap.removed.some((b) => b.key === key && applies(b.when, context))))
      return { type: 'swallow' };
  }
  // An unknown second stroke ends the sequence without typing into the editor.
  return prefix ? { type: 'swallow' } : { type: 'pass' };
}

function overlaps(a: When | undefined, b: When | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  // Different specific contexts: only focus and debug state can be true at the same time.
  const focus: When[] = ['editor', 'terminal', 'explorer'];
  if (focus.includes(a) && focus.includes(b)) return false;
  return !(
    (a === 'debugging' && b === 'notDebugging') ||
    (a === 'notDebugging' && b === 'debugging')
  );
}

/**
 * Keys that trigger more than one command in the same context. A context specific binding
 * overriding a global one is deliberate and not reported.
 */
export function findConflicts(bindings: Binding[]): Map<string, string[]> {
  const conflicts = new Map<string, string[]>();
  for (const [index, a] of bindings.entries()) {
    for (const b of bindings.slice(index + 1)) {
      if (a.command === b.command || !overlaps(a.when, b.when)) continue;
      const sameKey = a.key === b.key;
      const shadows = a.key.startsWith(`${b.key} `) || b.key.startsWith(`${a.key} `);
      if (!sameKey && !shadows) continue;
      const key = a.key.length <= b.key.length ? a.key : b.key;
      const commands = new Set([...(conflicts.get(key) ?? []), a.command, b.command]);
      conflicts.set(key, [...commands]);
    }
  }
  return conflicts;
}

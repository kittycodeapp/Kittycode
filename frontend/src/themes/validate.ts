import { COLOR_KEYS, SYNTAX_KEYS, TERMINAL_KEYS, type Theme } from './types';

const HEX = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Checks a theme loaded from disk (built in or from an extension). Returns the problems. */
export function themeProblems(value: unknown): string[] {
  const theme = value as Partial<Theme> | null;
  if (!theme || typeof theme !== 'object') return ['not an object'];
  const problems: string[] = [];
  if (!/^[a-z0-9][a-z0-9-]*$/.test(theme.id ?? '')) problems.push('invalid id');
  if (!theme.name) problems.push('missing name');
  if (theme.appearance !== 'light' && theme.appearance !== 'dark')
    problems.push('appearance must be "light" or "dark"');
  const sections = [
    ['colors', COLOR_KEYS],
    ['syntax', SYNTAX_KEYS],
    ['terminal', TERMINAL_KEYS],
  ] as const;
  for (const [section, keys] of sections) {
    const values = (theme[section] ?? {}) as Record<string, unknown>;
    for (const key of keys) {
      if (typeof values[key] !== 'string' || !HEX.test(values[key]))
        problems.push(`${section}.${key} must be a #rrggbb or #rrggbbaa color`);
    }
  }
  const effects = theme.effects;
  if (!effects || typeof effects.radius !== 'number' || typeof effects.blur !== 'number')
    problems.push('effects.radius and effects.blur must be numbers');
  // The backdrop goes into CSS, so only gradients and colors are allowed, never url().
  if (typeof effects?.backdrop !== 'string' || /url\s*\(|[;{}]/i.test(effects.backdrop))
    problems.push('effects.backdrop must be a color or gradients');
  const glass = theme.glass;
  if (glass !== undefined && ![glass.rim, glass.sheen, glass.saturate].every(Number.isFinite))
    problems.push('glass.rim, glass.sheen and glass.saturate must be numbers');
  return problems;
}

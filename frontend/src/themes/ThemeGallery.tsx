/** Cards that preview each theme with its own colors. */
import { Check } from 'lucide-react';
import { updateSetting, useSetting } from '../settings/store';
import { findTheme, useThemes } from './registry';
import type { Theme } from './types';

function Preview({ theme }: { theme: Theme }) {
  const { colors: c, syntax: s } = theme;
  const line = (parts: [color: string, width: number][], indent = 0) => (
    <span className="preview-line" style={{ marginLeft: indent }}>
      {parts.map(([color, width], i) => (
        <i key={i} style={{ background: color, width }} />
      ))}
    </span>
  );
  return (
    <span className="theme-preview" style={{ background: theme.effects.backdrop }}>
      <span style={{ background: c.sidebar }} className="preview-side">
        <i style={{ background: c.accent }} />
        <i style={{ background: c.textMuted }} />
        <i style={{ background: c.textMuted }} />
      </span>
      <span style={{ background: c.editor }} className="preview-code">
        {line([
          [s.keyword, 16],
          [s.function, 24],
        ])}
        {line(
          [
            [s.variable, 14],
            [s.operator, 4],
            [s.string, 30],
          ],
          10,
        )}
        {line([[s.comment, 46]], 10)}
        {line(
          [
            [s.type, 20],
            [s.number, 10],
          ],
          10,
        )}
      </span>
      <span style={{ background: c.statusBar }} className="preview-status" />
    </span>
  );
}

export function ThemeGallery() {
  const themes = useThemes((s) => s.themes);
  const chosen = useSetting<string>('workbench.colorTheme');
  const active = findTheme(chosen, themes).id;
  return (
    <div className="theme-gallery" role="radiogroup" aria-label="Color theme">
      {themes.map((theme) => (
        <button
          key={theme.id}
          role="radio"
          aria-checked={theme.id === active}
          className={`theme-card${theme.id === active ? ' active' : ''}`}
          data-theme-id={theme.id}
          onClick={() => void updateSetting('workbench.colorTheme', theme.id)}
        >
          <Preview theme={theme} />
          <span className="theme-name">
            {theme.name}
            {theme.id === active && <Check size={14} />}
          </span>
          <span className="muted">{theme.description}</span>
        </button>
      ))}
    </div>
  );
}

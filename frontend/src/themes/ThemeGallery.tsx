/** Cards that preview each theme with its own colors. */
import { Check } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { updateSetting, useSetting } from '../settings/store';
import { previewGlass } from './apply';
import { LIQUID_COLORS, LIQUID_GLASS, liquidGlass } from './liquidGlass';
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

function Card({ theme, active }: { theme: Theme; active: boolean }) {
  return (
    <button
      role="radio"
      aria-checked={active}
      className={`theme-card${active ? ' active' : ''}`}
      data-theme-id={theme.id}
      onClick={() => void updateSetting('workbench.colorTheme', theme.id)}
    >
      <Preview theme={theme} />
      <span className="theme-name">
        {theme.name}
        {active && <Check size={14} />}
      </span>
      <span className="muted">{theme.description}</span>
    </button>
  );
}

/** Liquid Glass takes the whole first row: choosing it opens its colors and strength. */
function LiquidGlass({ active }: { active: boolean }) {
  const color = useSetting<string>('workbench.liquidGlass.color');
  const strength = useSetting<number>('workbench.liquidGlass.strength');
  // While the slider is being dragged; saved when it is let go.
  const [dragged, setDragged] = useState<number | null>(null);
  // The same, for handlers that run before the next render.
  const unsaved = useRef<number | null>(null);
  const shown = dragged ?? strength;
  const save = () => {
    if (unsaved.current === null) return;
    void updateSetting('workbench.liquidGlass.strength', unsaved.current);
    unsaved.current = null;
  };
  const commit = () => {
    save();
    setDragged(null);
  };
  // A page closed in the middle of a drag keeps what the window already shows.
  useEffect(() => save, []);
  return (
    <div className={`liquid-card${active ? ' active' : ''}`}>
      <Card theme={liquidGlass({ color, strength: shown })} active={active} />
      {!active && <span className="muted">Click it to choose its color and strength.</span>}
      {active && (
        <div className="liquid-options">
          <span>Color</span>
          <div className="swatches" role="radiogroup" aria-label="Glass color">
            {LIQUID_COLORS.map((c) => (
              <button
                key={c.id}
                role="radio"
                aria-checked={c.id === color}
                aria-label={c.name}
                title={c.name}
                className="swatch"
                data-color={c.id}
                style={{ background: liquidGlass({ color: c.id, strength: 0 }).colors.accent }}
                onClick={() => void updateSetting('workbench.liquidGlass.color', c.id)}
              />
            ))}
          </div>
          <span>Strength</span>
          <div className="strength">
            <input
              type="range"
              aria-label="Glass strength"
              min={0}
              max={100}
              step={5}
              value={shown}
              onChange={(e) => {
                const value = Number(e.target.value);
                unsaved.current = value;
                setDragged(value);
                previewGlass({ color, strength: value });
              }}
              onPointerUp={commit}
              onKeyUp={commit}
              onBlur={commit}
            />
            <output>{shown}%</output>
          </div>
        </div>
      )}
    </div>
  );
}

export function ThemeGallery() {
  const themes = useThemes((s) => s.themes);
  const chosen = useSetting<string>('workbench.colorTheme');
  const active = findTheme(chosen, themes).id;
  return (
    <div className="theme-gallery" role="radiogroup" aria-label="Color theme">
      {themes.map((theme) =>
        theme.id === LIQUID_GLASS ? (
          <LiquidGlass key={theme.id} active={theme.id === active} />
        ) : (
          <Card key={theme.id} theme={theme} active={theme.id === active} />
        ),
      )}
    </div>
  );
}

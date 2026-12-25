/** The settings screen, generated from the schema. */
import { RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { executeCommand } from '../commands/registry';
import { IconButton } from '../components/IconButton';
import { api } from '../ipc';
import { reportError } from '../state/ui';
import { IconGallery } from '../themes/IconGallery';
import { ThemeGallery } from '../themes/ThemeGallery';
import {
  CATEGORIES,
  SETTINGS,
  useExtensionSettings,
  type Category,
  type SettingDefinition,
} from './schema';
import { read, updateSetting, useSettings } from './store';

function Control({ definition }: { definition: SettingDefinition }) {
  const value = useSettings((s) => read(s.values, definition.key));
  const set = (next: typeof value) => void updateSetting(definition.key, next);
  const id = `setting-${definition.key}`;

  if (typeof definition.default === 'boolean')
    return (
      <input
        id={id}
        type="checkbox"
        className="switch"
        checked={value === true}
        onChange={(e) => set(e.target.checked)}
      />
    );
  if (definition.options)
    return (
      <select id={id} className="field" value={String(value)} onChange={(e) => set(e.target.value)}>
        {definition.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    );
  if (typeof definition.default === 'number')
    return (
      <input
        id={id}
        key={String(value)}
        type="number"
        className="field narrow"
        defaultValue={Number(value)}
        min={definition.min}
        max={definition.max}
        step={definition.step ?? 1}
        onBlur={(e) => e.target.value && set(Number(e.target.value))}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
    );
  if (Array.isArray(definition.default))
    return (
      <textarea
        id={id}
        className="field"
        rows={3}
        spellCheck={false}
        defaultValue={(value as string[]).join('\n')}
        onBlur={(e) =>
          set(
            e.target.value
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean),
          )
        }
      />
    );
  return (
    <input
      id={id}
      key={String(value)}
      className="field"
      spellCheck={false}
      defaultValue={String(value)}
      onBlur={(e) => set(e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}

function Row({ definition }: { definition: SettingDefinition }) {
  const modified = useSettings((s) => definition.key in s.values);
  return (
    <div className={`setting${modified ? ' modified' : ''}`}>
      <label htmlFor={`setting-${definition.key}`}>
        <strong>{definition.title}</strong>
        <code>{definition.key}</code>
        {definition.description && <span className="muted">{definition.description}</span>}
      </label>
      <div className="setting-control">
        {modified && (
          <IconButton
            icon={RotateCcw}
            label="Reset to default"
            onClick={() => void updateSetting(definition.key, undefined)}
          />
        )}
        <Control definition={definition} />
      </div>
    </div>
  );
}

/** Chosen with pictures on the Themes page, so not listed again below them. */
const IN_GALLERY = [
  'workbench.colorTheme',
  'workbench.liquidGlass.color',
  'workbench.liquidGlass.strength',
  'workbench.fileIcons',
  'workbench.folderIcons',
];

function Extra({ category }: { category: Category }) {
  if (category === 'Themes')
    return (
      <>
        <IconGallery />
        <h3>Color theme</h3>
        <ThemeGallery />
      </>
    );
  if (category === 'Keyboard Shortcuts')
    return (
      <button
        className="button"
        onClick={() => void executeCommand('workbench.action.openGlobalKeybindings')}
      >
        Open the keyboard shortcut editor
      </button>
    );
  if (category === 'Advanced')
    return (
      <button
        className="button"
        onClick={() =>
          void api
            .configPath('settings')
            .then((path) => executeCommand('kittycode.openPath', path))
            .catch(reportError)
        }
      >
        Open settings.json
      </button>
    );
  return null;
}

export function SettingsEditor() {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<Category>('Appearance');
  const broken = useSettings((s) => s.broken);
  const contributed = useExtensionSettings((s) => s.definitions);
  const all = [...SETTINGS, ...contributed];
  const needle = query.trim().toLowerCase();
  const matches = (d: SettingDefinition) =>
    `${d.title} ${d.key} ${d.description ?? ''} ${d.category}`.toLowerCase().includes(needle);
  const shown = needle
    ? CATEGORIES.filter((c) => all.some((d) => d.category === c && matches(d)))
    : [category];

  return (
    <div className="page settings-page">
      <header>
        <h1>Settings</h1>
        <input
          className="field"
          placeholder="Search settings"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </header>
      {broken && (
        <div className="notice error">
          settings.json could not be read, so changes cannot be saved. Fix the file and restart.
        </div>
      )}
      <div className="page-body">
        <nav aria-label="Setting categories">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              className={`list-row${!needle && c === category ? ' selected' : ''}`}
              onClick={() => {
                setCategory(c);
                setQuery('');
              }}
            >
              {c}
            </button>
          ))}
        </nav>
        <div className="page-content">
          {shown.map((c) => (
            <section key={c}>
              <h2>{c}</h2>
              <Extra category={c} />
              {all
                .filter((d) => d.category === c && !IN_GALLERY.includes(d.key) && matches(d))
                .map((d) => (
                  <Row key={d.key} definition={d} />
                ))}
            </section>
          ))}
          {!shown.length && <p className="empty">No setting matches “{query}”.</p>}
        </div>
      </div>
    </div>
  );
}

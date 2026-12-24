/** Search, change, import and export keyboard shortcuts. */
import { open, save } from '@tauri-apps/plugin-dialog';
import { Pencil, RotateCcw, Trash2, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { findConflicts, type Binding } from '../commands/keybindings';
import { eventToChords, formatBinding } from '../commands/keys';
import { commandTitle, useCommands } from '../commands/registry';
import {
  defaultsFor,
  isBinding,
  saveKeybindings,
  setRecordingShortcut,
  useKeymap,
} from '../commands/service';
import { IconButton } from '../components/IconButton';
import { api } from '../ipc';
import { confirm, notify, reportError } from '../state/ui';

/** The user entries that give `command` exactly the binding `key`, or none when `key` is null. */
function rebind(
  command: string,
  key: string | null,
  defaults: Binding[],
  user: Binding[],
): Binding[] {
  const others = user.filter((b) => b.command !== command && b.command !== `-${command}`);
  const own = defaults.filter((b) => b.command === command);
  const removals = own.map((b) => ({ ...b, command: `-${command}` }));
  const when = own[0]?.when ?? user.find((b) => b.command === command)?.when;
  return [...others, ...removals, ...(key ? [{ key, command, ...(when ? { when } : {}) }] : [])];
}

function Recorder({ onDone }: { onDone: (key: string | null) => void }) {
  const platform = useKeymap((s) => s.platform);
  const [chords, setChords] = useState<string[]>([]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
      if (plain && event.key === 'Escape') return onDone(null);
      if (plain && event.key === 'Enter' && chords.length) return onDone(chords.join(' '));
      const chord = eventToChords(event)[0];
      if (chord) setChords((current) => (current.length >= 2 ? [chord] : [...current, chord]));
    };
    setRecordingShortcut(true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      setRecordingShortcut(false);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [chords, onDone]);
  return (
    <span className="recorder">
      {chords.length ? (
        <kbd>{formatBinding(chords.join(' '), platform)}</kbd>
      ) : (
        <em>Press the new shortcut…</em>
      )}
      <button
        className="button small primary"
        disabled={!chords.length}
        onClick={() => onDone(chords.join(' '))}
      >
        Save
      </button>
      <button className="button small" onClick={() => onDone(null)}>
        Cancel
      </button>
    </span>
  );
}

async function exportBindings(user: Binding[]) {
  const target = await save({ defaultPath: 'keybindings.json', title: 'Export Shortcuts' });
  if (!target) return;
  await api.writeFile(target, `${JSON.stringify(user, null, 2)}\n`, false, null, false);
  notify('Shortcuts exported.', 'success');
}

async function importBindings() {
  const source = await open({
    title: 'Import Shortcuts',
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (!source) return;
  const parsed: unknown = JSON.parse((await api.readFile(source)).content);
  if (!Array.isArray(parsed) || !parsed.every(isBinding))
    throw new Error('Expected a list of objects with "key" and "command".');
  await saveKeybindings(parsed);
  notify(`Imported ${parsed.length} shortcuts.`, 'success');
}

async function resetAll() {
  if (await confirm('Reset all shortcuts?', 'Your changes are removed.', 'Reset', true))
    await saveKeybindings([]).catch(reportError);
}

export function KeybindingsEditor() {
  const { keymap, user, platform } = useKeymap();
  const commands = useCommands((s) => s.commands);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [editing, setEditing] = useState<string | null>(null);

  const conflicts = useMemo(() => findConflicts(keymap.bindings), [keymap]);
  const categories = [...new Set(Object.values(commands).map((c) => c.category ?? 'Other'))].sort();
  const needle = query.trim().toLowerCase();

  const rows = Object.values(commands)
    .filter((c) => !c.hidden)
    .map((command) => {
      const bindings = keymap.bindings.filter((b) => b.command === command.id);
      return { command, bindings, title: commandTitle(command.id) };
    })
    .filter(
      ({ command, bindings, title }) =>
        (!category || (command.category ?? 'Other') === category) &&
        (!needle ||
          `${title} ${command.id}`.toLowerCase().includes(needle) ||
          bindings.some(
            (b) =>
              b.key.includes(needle) ||
              formatBinding(b.key, platform).toLowerCase().includes(needle),
          )),
    )
    .sort((a, b) => a.title.localeCompare(b.title));

  const change = (command: string, key: string | null) =>
    saveKeybindings(rebind(command, key, defaultsFor(platform), user)).catch(reportError);

  return (
    <div className="page keybindings-page">
      <header>
        <h1>Keyboard Shortcuts</h1>
        <input
          className="field"
          placeholder="Search by command or key"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          className="field"
          aria-label="Category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <button className="button" onClick={() => void importBindings().catch(reportError)}>
          Import…
        </button>
        <button className="button" onClick={() => void exportBindings(user).catch(reportError)}>
          Export…
        </button>
        <button className="button" disabled={!user.length} onClick={() => void resetAll()}>
          Reset All
        </button>
      </header>
      {conflicts.size > 0 && (
        <div className="notice warning">
          Conflicts:{' '}
          {[...conflicts]
            .map(
              ([key, ids]) =>
                `${formatBinding(key, platform)} (${ids.map(commandTitle).join(', ')})`,
            )
            .join('; ')}
        </div>
      )}
      <div className="keybinding-list">
        {rows.map(({ command, bindings, title }) => (
          <div key={command.id} className="keybinding-row" data-command={command.id}>
            <span className="ellipsis" title={command.id}>
              {title}
            </span>
            <span className="keys">
              {editing === command.id ? (
                <Recorder
                  onDone={(key) => {
                    setEditing(null);
                    if (key) void change(command.id, key);
                  }}
                />
              ) : (
                bindings.map((b, i) => (
                  <span key={i}>
                    <kbd>{formatBinding(b.key, platform)}</kbd>
                    {b.when && <small className="muted">{b.when}</small>}
                    {[...conflicts].some(
                      ([key, ids]) => key === b.key && ids.includes(command.id),
                    ) && <TriangleAlert size={13} className="warning" aria-label="Conflict" />}
                  </span>
                ))
              )}
            </span>
            <span className="row-actions">
              <IconButton icon={Pencil} label="Change" onClick={() => setEditing(command.id)} />
              <IconButton
                icon={Trash2}
                label="Remove"
                disabled={!bindings.length}
                onClick={() => void change(command.id, null)}
              />
              <IconButton
                icon={RotateCcw}
                label="Reset"
                disabled={!user.some((b) => b.command.replace(/^-/, '') === command.id)}
                onClick={() =>
                  void saveKeybindings(
                    user.filter((b) => b.command.replace(/^-/, '') !== command.id),
                  ).catch(reportError)
                }
              />
            </span>
          </div>
        ))}
        {!rows.length && <p className="empty">No command matches.</p>}
      </div>
    </div>
  );
}

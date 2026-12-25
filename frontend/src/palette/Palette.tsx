/** Command palette, quick open, go to line and every "pick one of these" prompt. */
import { Search } from 'lucide-react';
import * as monaco from 'monaco-editor';
import { useEffect, useMemo, useRef, useState } from 'react';
import { keybindingLabel } from '../commands/service';
import { executeCommand, useCommands } from '../commands/registry';
import { FileIcon } from '../components/FileIcon';
import { VirtualList } from '../components/VirtualList';
import { openFile } from '../editor/actions';
import { activeEditor, revealPosition } from '../editor/instances';
import { api, type FileHit } from '../ipc';
import { basename, dirname } from '../lib/paths';
import { fuzzyFilter } from '../lib/fuzzy';
import { closePalette, reportError, useUi, type PaletteState } from '../state/ui';
import { useWorkspace } from '../state/workspace';

interface Item {
  id: string;
  label: string;
  indices: number[];
  detail?: string;
  shortcut?: string;
  file?: string;
  run: () => void;
}

const RECENT_KEY = 'kittycode.recentCommands';
const recentCommands = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[];
  } catch {
    return [];
  }
};

function commandItems(query: string): Item[] {
  const recent = recentCommands();
  const commands = Object.values(useCommands.getState().commands)
    .filter((c) => !c.hidden && (c.enabled?.() ?? true))
    .map((c) => ({ command: c, title: c.category ? `${c.category}: ${c.title}` : c.title }))
    .sort((a, b) => {
      const rank = (id: string) => {
        const at = recent.indexOf(id);
        return at < 0 ? recent.length : at;
      };
      return rank(a.command.id) - rank(b.command.id) || a.title.localeCompare(b.title);
    });
  return fuzzyFilter(commands, query, (c) => c.title).map(({ item, indices }) => ({
    id: item.command.id,
    label: item.title,
    indices,
    shortcut: keybindingLabel(item.command.id),
    run: () => {
      localStorage.setItem(
        RECENT_KEY,
        JSON.stringify(
          [item.command.id, ...recent.filter((id) => id !== item.command.id)].slice(0, 8),
        ),
      );
      void executeCommand(item.command.id);
    },
  }));
}

function Highlighted({ text, indices }: { text: string; indices: number[] }) {
  if (!indices.length) return <>{text}</>;
  const marked = new Set(indices);
  return <>{[...text].map((char, i) => (marked.has(i) ? <mark key={i}>{char}</mark> : char))}</>;
}

/** Files matching the query, from the backend's index of the workspace. */
function useFiles(query: string | null): Item[] {
  const [hits, setHits] = useState<FileHit[]>([]);
  useEffect(() => {
    if (query === null || !useWorkspace.getState().roots.length) return setHits([]);
    let current = true;
    const timer = setTimeout(() => {
      api
        .searchFiles(query, 100)
        .then((found) => current && setHits(found))
        .catch(reportError);
    }, 20);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);
  return hits.map((hit) => {
    const name = basename(hit.relative);
    const offset = hit.relative.length - name.length;
    return {
      id: hit.path,
      label: name,
      indices: hit.indices.map((i) => i - offset).filter((i) => i >= 0),
      detail: offset > 0 ? dirname(hit.relative) : '',
      file: hit.path,
      run: () => void openFile(hit.path),
    };
  });
}

function PaletteBox({ state }: { state: PaletteState }) {
  const pick = state.pick;
  const [query, setQuery] = useState(state.initial);
  // A list with a current choice opens on it: starting at the top would preview the first
  // entry for a moment.
  const [index, setIndex] = useState(() =>
    Math.max(0, pick?.items.findIndex((i) => i.id === pick.selected) ?? 0),
  );
  const input = useRef<HTMLInputElement>(null);
  const commandMode = !pick && query.startsWith('>');
  const lineMode = !pick && query.startsWith(':');
  const files = useFiles(!pick && !commandMode && !lineMode ? query : null);

  const items = useMemo((): Item[] => {
    if (pick)
      return fuzzyFilter(pick.items, query, (i) => i.label).map(({ item, indices }) => ({
        ...item,
        indices,
        run: () => pick.resolve(item.id),
      }));
    if (commandMode) return commandItems(query.slice(1).trim());
    if (lineMode) {
      const [line, column] = query.slice(1).split(/[:,]/).map(Number);
      const model = activeEditor()?.getModel();
      if (!model) return [];
      const valid = Number.isInteger(line) && line! > 0;
      return [
        {
          id: 'line',
          label: valid
            ? `Go to line ${line}${column ? `, column ${column}` : ''}`
            : `Type a line number from 1 to ${model.getLineCount()}`,
          indices: [],
          run: () => {
            if (valid) revealPosition(model, line!, column || 1);
          },
        },
      ];
    }
    return [];
  }, [pick, query, commandMode, lineMode]);

  const list = !pick && !commandMode && !lineMode ? files : items;
  const selected = Math.min(index, Math.max(0, list.length - 1));

  useEffect(() => {
    input.current?.focus();
  }, []);

  useEffect(() => {
    const item = list[selected];
    if (item) pick?.preview?.(item.id);
    // The preview follows the selection; `list` and `pick` are new objects on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, query]);

  const accept = (item: Item | undefined) => {
    if (!item) return;
    // Close first: the command may open the palette again.
    useUi.setState({ palette: null });
    item.run();
  };

  const close = () => {
    closePalette();
    const editor: monaco.editor.ICodeEditor | undefined = activeEditor();
    editor?.focus();
  };

  return (
    <div
      className="palette-backdrop"
      onPointerDown={(e) => e.target === e.currentTarget && close()}
    >
      <div className="palette popup" role="dialog" aria-label="Command palette">
        <div className="palette-search">
          <Search size={16} aria-hidden />
          <input
            ref={input}
            className="field"
            value={query}
            spellCheck={false}
            placeholder={
              pick?.placeholder ?? 'Search files by name. Type > for commands, : to go to a line.'
            }
            role="combobox"
            aria-expanded="true"
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') close();
              else if (e.key === 'Enter') accept(list[selected]);
              else if (e.key === 'ArrowDown') setIndex((selected + 1) % Math.max(1, list.length));
              else if (e.key === 'ArrowUp')
                setIndex((selected - 1 + list.length) % Math.max(1, list.length));
              else return;
              e.preventDefault();
            }}
          />
        </div>
        <div className="palette-list" style={{ height: Math.min(list.length, 12) * 30 }}>
          <VirtualList
            role="listbox"
            count={list.length}
            rowHeight={30}
            reveal={selected}
            row={(i) => {
              const item = list[i]!;
              return (
                <div
                  key={item.id}
                  role="option"
                  aria-selected={i === selected}
                  className={`palette-row${i === selected ? ' selected' : ''}`}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => accept(item)}
                >
                  {item.file && <FileIcon path={item.file} />}
                  <span className="ellipsis">
                    <Highlighted text={item.label} indices={item.indices} />
                  </span>
                  {item.detail && <span className="muted ellipsis">{item.detail}</span>}
                  {item.shortcut && <kbd>{item.shortcut}</kbd>}
                </div>
              );
            }}
          />
        </div>
        {list.length === 0 && <p className="empty">No matching results.</p>}
      </div>
    </div>
  );
}

export function Palette() {
  const state = useUi((s) => s.palette);
  if (!state) return null;
  return <PaletteBox key={state.pick?.placeholder ?? state.initial} state={state} />;
}

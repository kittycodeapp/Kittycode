import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { ChevronRight, CopyMinus, FilePlus2, FolderPlus, RefreshCw } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { executeCommand } from '../commands/registry';
import { FileIcon } from '../components/FileIcon';
import { FolderIcon } from '../components/FolderIcon';
import { IconButton } from '../components/IconButton';
import { VirtualList } from '../components/VirtualList';
import { openFile, openToSide } from '../editor/actions';
import { activeTab, useTabs } from '../editor/tabs';
import { decoration, useGit } from '../git/store';
import type { DirEntry } from '../ipc';
import { beginDrag, useDrop } from '../lib/drag';
import { basename, dirname, invalidName, join, relativeTo, rootOf, toNative } from '../lib/paths';
import { reportError, showMenu, type MenuItem } from '../state/ui';
import { addFolderDialog, openFolderDialog, removeFolder, useWorkspace } from '../state/workspace';
import { createEntry, paste, renameEntry, transfer, trashEntry } from './operations';
import { collapseAll, refreshExplorer, setExpanded, useExplorer } from './store';

const ROW = 24;

interface Row {
  path: string;
  name: string;
  dir: boolean;
  depth: number;
  root: boolean;
  ignored: boolean;
  /** The name field for a new entry. */
  draft?: boolean;
}

function useRows(): Row[] {
  const roots = useWorkspace((s) => s.roots);
  const children = useExplorer((s) => s.children);
  const expanded = useExplorer((s) => s.expanded);
  const editing = useExplorer((s) => s.editing);
  return useMemo(() => {
    const rows: Row[] = [];
    const walk = (folder: string, depth: number) => {
      if (editing?.type === 'create' && editing.parent === folder)
        rows.push({
          path: `${folder}/\0draft`,
          name: '',
          dir: editing.dir,
          depth,
          root: false,
          ignored: false,
          draft: true,
        });
      for (const entry of children[folder] ?? ([] as DirEntry[])) {
        rows.push({
          path: entry.path,
          name: entry.name,
          dir: entry.kind === 'dir',
          depth,
          root: false,
          ignored: entry.ignored,
        });
        if (entry.kind === 'dir' && expanded[entry.path]) walk(entry.path, depth + 1);
      }
    };
    for (const root of roots) {
      rows.push({
        path: root,
        name: basename(root),
        dir: true,
        depth: 0,
        root: true,
        ignored: false,
      });
      if (expanded[root]) walk(root, 1);
    }
    return rows;
  }, [roots, children, expanded, editing]);
}

/** Status letters for changed files, and a marker for folders that contain changes. */
function useDecorations() {
  const status = useGit((s) => s.status);
  const top = useGit((s) => s.top);
  return useMemo(() => {
    const files = new Map<string, { letter: string; kind: string }>();
    const folders = new Map<string, string>();
    for (const entry of status?.entries ?? []) {
      const path = join(top!, entry.path.replace(/\/$/, ''));
      const mark = decoration(entry);
      files.set(path, mark);
      for (let folder = dirname(path); folder.length > top!.length; folder = dirname(folder))
        folders.set(folder, mark.kind);
    }
    return { files, folders };
  }, [status, top]);
}

function NameInput({
  initial,
  onDone,
}: {
  initial: string;
  onDone: (name: string | null) => void;
}) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const problem = value && value !== initial ? invalidName(value) : null;
  const finish = (name: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(name && !invalidName(name) && name !== initial ? name : null);
  };
  return (
    <input
      className={`name-input${problem ? ' invalid' : ''}`}
      value={value}
      title={problem ?? undefined}
      autoFocus
      spellCheck={false}
      onFocus={(e) => {
        const dot = initial.lastIndexOf('.');
        e.currentTarget.setSelectionRange(0, dot > 0 ? dot : initial.length);
      }}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => finish(value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !problem) finish(value);
        if (e.key === 'Escape') finish(null);
      }}
      onClick={(e) => e.stopPropagation()}
    />
  );
}

function startCreate(parent: string, dir: boolean) {
  void setExpanded(parent, true);
  useExplorer.setState({ editing: { type: 'create', parent, dir } });
}

function targetFolder(): string | null {
  const { selected, children } = useExplorer.getState();
  const roots = useWorkspace.getState().roots;
  if (!selected) return roots[0] ?? null;
  if (roots.includes(selected) || children[selected]) return selected;
  return dirname(selected);
}

export function ExplorerActions() {
  const roots = useWorkspace((s) => s.roots);
  if (!roots.length) return null;
  return (
    <>
      <IconButton
        icon={FilePlus2}
        label="New file"
        onClick={() => startCreate(targetFolder()!, false)}
      />
      <IconButton
        icon={FolderPlus}
        label="New folder"
        onClick={() => startCreate(targetFolder()!, true)}
      />
      <IconButton icon={RefreshCw} label="Refresh" onClick={() => void refreshExplorer()} />
      <IconButton icon={CopyMinus} label="Collapse folders" onClick={() => collapseAll(roots)} />
    </>
  );
}

function menuFor(row: Row, roots: string[]): MenuItem[] {
  const folder = row.dir ? row.path : dirname(row.path);
  const clipboard = useExplorer.getState().clipboard;
  const items: MenuItem[] = [];
  if (row.dir) {
    items.push(
      { label: 'New File…', run: () => startCreate(row.path, false) },
      { label: 'New Folder…', run: () => startCreate(row.path, true) },
    );
  } else {
    items.push({ label: 'Open to the Side', run: () => void openToSide(row.path) });
  }
  items.push({ label: '', separator: true });
  if (!row.root) {
    items.push(
      {
        label: 'Cut',
        run: () => useExplorer.setState({ clipboard: { path: row.path, cut: true } }),
      },
      {
        label: 'Copy',
        run: () => useExplorer.setState({ clipboard: { path: row.path, cut: false } }),
      },
    );
  }
  items.push(
    { label: 'Paste', disabled: !clipboard, run: () => void paste(folder) },
    { label: 'Copy Path', run: () => void writeText(toNative(row.path)).catch(reportError) },
    {
      label: 'Copy Relative Path',
      run: () => void writeText(toNative(relativeTo(row.path, roots))).catch(reportError),
    },
    {
      label: 'Reveal in File Manager',
      run: () => void revealItemInDir(toNative(row.path)).catch(reportError),
    },
  );
  if (!row.dir)
    items.push({
      label: 'File History…',
      run: () => void executeCommand('kittycode.fileHistory', row.path),
    });
  items.push({ label: '', separator: true });
  if (row.root) {
    items.push(
      { label: 'Add Folder to Workspace…', run: () => void addFolderDialog() },
      { label: 'Remove Folder from Workspace', run: () => void removeFolder(row.path) },
    );
  } else {
    items.push(
      {
        label: 'Rename…',
        run: () => useExplorer.setState({ editing: { type: 'rename', path: row.path } }),
      },
      { label: 'Move to Trash', danger: true, run: () => void trashEntry(row.path) },
    );
  }
  return items;
}

function TreeRow({
  row,
  decorations,
}: {
  row: Row;
  decorations: ReturnType<typeof useDecorations>;
}) {
  const roots = useWorkspace((s) => s.roots);
  const selected = useExplorer((s) => s.selected === row.path);
  const open = useExplorer((s) => !!s.expanded[row.path]);
  const renaming = useExplorer((s) => s.editing?.type === 'rename' && s.editing.path === row.path);
  const cut = useExplorer((s) => s.clipboard?.cut && s.clipboard.path === row.path);
  const folder = row.dir ? row.path : dirname(row.path);
  const drop = useDrop({
    accepts: ['file'],
    drop: (drag) => void transfer(drag.data.path!, folder, false),
  });
  const mark = row.dir ? undefined : decorations.files.get(row.path);
  const kind = mark?.kind ?? decorations.folders.get(row.path);

  const activate = (preview: boolean) => {
    useExplorer.setState({ selected: row.path });
    if (row.dir) void setExpanded(row.path, !open);
    else void openFile(row.path, { preview });
  };

  const finishName = (name: string | null) => {
    const editing = useExplorer.getState().editing;
    useExplorer.setState({ editing: null });
    if (!name || !editing) return;
    if (editing.type === 'create') void createEntry(editing.parent, name, editing.dir);
    else void renameEntry(editing.path, join(dirname(editing.path), name));
  };

  return (
    <div
      ref={drop}
      role="treeitem"
      aria-selected={selected}
      aria-expanded={row.dir ? open : undefined}
      data-path={row.path}
      className={`tree-row${selected ? ' selected' : ''}${row.ignored || cut ? ' dim' : ''}${
        row.root ? ' root' : ''
      }${kind ? ` git-${kind}` : ''}`}
      style={{ paddingLeft: 6 + row.depth * 12, '--depth': row.depth } as React.CSSProperties}
      onPointerDown={(e) => {
        if (!row.root && !row.draft && !renaming)
          beginDrag(e, { kind: 'file', label: row.name, data: { path: row.path } });
      }}
      onClick={(e) => !row.draft && !renaming && activate(e.detail === 1)}
      onDoubleClick={() => !row.dir && !renaming && void openFile(row.path, { preview: false })}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        useExplorer.setState({ selected: row.path });
        showMenu(e, menuFor(row, roots));
      }}
    >
      <span className={`chevron${open ? ' open' : ''}`}>
        {row.dir && <ChevronRight size={14} />}
      </span>
      {row.dir ? <FolderIcon name={row.name} open={!!open} /> : <FileIcon path={row.name} />}
      {row.draft || renaming ? (
        <NameInput initial={row.name} onDone={finishName} />
      ) : (
        <span className="ellipsis">{row.name}</span>
      )}
      {mark && <span className="git-letter">{mark.letter}</span>}
    </div>
  );
}

function onKeyDown(event: React.KeyboardEvent, rows: Row[]) {
  const { selected, expanded, editing } = useExplorer.getState();
  if (editing) return;
  const index = rows.findIndex((r) => r.path === selected);
  const row = rows[index];
  const select = (i: number) => {
    const next = rows[Math.max(0, Math.min(rows.length - 1, i))];
    if (next) useExplorer.setState({ selected: next.path });
  };
  const mod = event.metaKey || event.ctrlKey;
  const handled = (() => {
    switch (event.key) {
      case 'ArrowDown':
        select(index + 1);
        return true;
      case 'ArrowUp':
        select(index - 1);
        return true;
      case 'ArrowRight':
        if (row?.dir) {
          if (!expanded[row.path]) void setExpanded(row.path, true);
          else select(index + 1);
        }
        return true;
      case 'ArrowLeft':
        if (row?.dir && expanded[row.path]) void setExpanded(row.path, false);
        else if (row && !row.root) useExplorer.setState({ selected: dirname(row.path) });
        return true;
      case 'Enter':
      case 'F2':
        if (!row) return false;
        if (event.key === 'F2' && !row.root)
          useExplorer.setState({ editing: { type: 'rename', path: row.path } });
        else if (row.dir) void setExpanded(row.path, !expanded[row.path]);
        else void openFile(row.path);
        return true;
      case 'Delete':
      case 'Backspace':
        if (!row || row.root || (event.key === 'Backspace' && !mod)) return false;
        void trashEntry(row.path);
        return true;
      case 'c':
      case 'x':
        if (!mod || !row || row.root) return false;
        useExplorer.setState({ clipboard: { path: row.path, cut: event.key === 'x' } });
        return true;
      case 'v':
        if (!mod || !row) return false;
        void paste(row.dir ? row.path : dirname(row.path));
        return true;
      default:
        return false;
    }
  })();
  if (handled) event.preventDefault();
}

export function Explorer() {
  const roots = useWorkspace((s) => s.roots);
  const trusted = useWorkspace((s) => s.trusted);
  const rows = useRows();
  const decorations = useDecorations();
  const selected = useExplorer((s) => s.selected);
  const revealIndex = rows.findIndex((r) => r.path === selected);
  const activePath = useTabs((s) => activeTab(s)?.path);
  const rootDrop = useDrop({
    accepts: ['file'],
    drop: (drag) => roots[0] && void transfer(drag.data.path!, roots[0], false),
  });

  if (!roots.length)
    return (
      <div className="empty">
        <p>No folder is open.</p>
        <button className="button primary" onClick={() => void openFolderDialog()}>
          Open Folder
        </button>
      </div>
    );

  return (
    <div className="explorer" data-context="explorer" ref={rootDrop}>
      {!trusted && (
        <button
          className="trust-banner"
          onClick={() => void executeCommand('kittycode.trustWorkspace')}
        >
          Restricted mode. Trust this folder…
        </button>
      )}
      <VirtualList
        role="tree"
        label="Files"
        count={rows.length}
        rowHeight={ROW}
        reveal={revealIndex}
        onKeyDown={(e) => onKeyDown(e, rows)}
        onContextMenu={(e) => {
          e.preventDefault();
          const root = rows.find((r) => r.path === rootOf(activePath ?? '', roots)) ?? rows[0];
          if (root) showMenu(e, menuFor(root, roots));
        }}
        row={(i) => <TreeRow key={rows[i]!.path} row={rows[i]!} decorations={decorations} />}
      />
    </div>
  );
}

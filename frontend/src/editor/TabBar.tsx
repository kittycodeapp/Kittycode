/** The tabs of one editor group. A single group's are in the title bar, split ones keep their own. */
import { Columns2, Rows2, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { FileIcon } from '../components/FileIcon';
import { IconButton } from '../components/IconButton';
import { beginDrag, useDrop, type DragPayload, type Point } from '../lib/drag';
import { showMenu } from '../state/ui';
import { openFile, requestCloseTab } from './actions';
import { useDocuments } from './documents';
import { activateTab, moveTab, pinTab, splitGroup, useTabs, type Group, type Tab } from './tabs';

function EditorTab({ group, tab, index }: { group: Group; tab: Tab; index: number }) {
  const active = group.active === tab.id;
  const dirty = useDocuments((s) => !!(tab.docKey && s.dirty[tab.docKey]));
  const conflict = useDocuments((s) => !!(tab.docKey && s.conflicts[tab.docKey]));
  const drop = useDrop({
    accepts: ['tab', 'file'],
    drop: (drag, point) => dropOnTabBar(drag, group.id, indexAt(point)),
  });
  const element = useRef<HTMLDivElement | null>(null);
  const indexAt = (point: Point) => {
    const box = element.current!.getBoundingClientRect();
    return point.x > box.left + box.width / 2 ? index + 1 : index;
  };
  const close = () => void requestCloseTab(group.id, tab.id);
  return (
    <div
      ref={(el) => {
        element.current = el;
        drop(el);
      }}
      role="tab"
      aria-selected={active}
      title={tab.path ?? tab.title}
      data-tab={tab.title}
      className={`tab${active ? ' active' : ''}${tab.preview ? ' preview' : ''}${
        dirty ? ' dirty' : ''
      }${conflict ? ' conflict' : ''}`}
      onPointerDown={(e) => {
        if (e.button === 0) activateTab(group.id, tab.id);
        beginDrag(e, { kind: 'tab', label: tab.title, data: { group: group.id, tab: tab.id } });
      }}
      onDoubleClick={() => pinTab(group.id, tab.id)}
      onAuxClick={(e) => e.button === 1 && close()}
      onContextMenu={(e) => {
        e.preventDefault();
        showMenu(e, [
          { label: 'Close', run: close },
          {
            label: 'Close Others',
            run: () => {
              for (const other of group.tabs)
                if (other.id !== tab.id) void requestCloseTab(group.id, other.id);
            },
          },
          { label: '', separator: true },
          {
            label: 'Split Right',
            run: () => {
              activateTab(group.id, tab.id);
              splitGroup('row', group.id);
            },
          },
          {
            label: 'Split Down',
            run: () => {
              activateTab(group.id, tab.id);
              splitGroup('column', group.id);
            },
          },
        ]);
      }}
    >
      {tab.path && <FileIcon path={tab.path} />}
      <span className="tab-title">{tab.title}</span>
      <button
        className="tab-close"
        aria-label={`Close ${tab.title}`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          close();
        }}
      >
        <X size={14} />
      </button>
    </div>
  );
}

export function dropOnTabBar(drag: DragPayload, groupId: string, index: number) {
  if (drag.kind === 'tab') moveTab(drag.data.group!, drag.data.tab!, groupId, index);
  else if (drag.kind === 'file') void openFile(drag.data.path!, { groupId });
}

/** `inTitle`: what is left free of the strip moves the window. */
export function TabBar({ groupId, inTitle }: { groupId: string; inTitle?: boolean }) {
  const group = useTabs((s) => s.groups[groupId]);
  const bar = useDrop({
    accepts: ['tab', 'file'],
    drop: (drag) => dropOnTabBar(drag, groupId, Number.MAX_SAFE_INTEGER),
  });
  // Many tabs scroll. The one in use stays in sight, also when the strip gets narrower.
  const strip = useRef<HTMLDivElement | null>(null);
  const shown = group?.tabs.length ? group.active : undefined;
  useEffect(() => {
    const element = strip.current;
    if (!element || !shown) return;
    const reveal = () => {
      const tab = element.querySelector('.tab.active')?.getBoundingClientRect();
      const box = element.getBoundingClientRect();
      if (tab && tab.left < box.left) element.scrollLeft -= box.left - tab.left;
      else if (tab && tab.right > box.right) element.scrollLeft += tab.right - box.right;
    };
    const resized = new ResizeObserver(reveal);
    resized.observe(element);
    return () => resized.disconnect();
  }, [shown]);
  if (!group?.tabs.length) return null;
  return (
    <div className="tab-bar">
      <div
        className="tabs"
        role="tablist"
        ref={(el) => {
          strip.current = el;
          bar(el);
        }}
        data-tauri-drag-region={inTitle || undefined}
      >
        {group.tabs.map((t, i) => (
          <EditorTab key={t.id} group={group} tab={t} index={i} />
        ))}
      </div>
      <div className="view-actions">
        <IconButton
          icon={Columns2}
          label="Split right"
          onClick={() => splitGroup('row', groupId)}
        />
        <IconButton icon={Rows2} label="Split down" onClick={() => splitGroup('column', groupId)} />
      </div>
    </div>
  );
}

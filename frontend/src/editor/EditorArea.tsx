/** The editor area: a tree of split groups, each with its own tabs. */
import { useRef } from 'react';
import { DebugToolbar } from '../debug/DebugToolbar';
import { ExtensionPage } from '../extensions/ExtensionPage';
import { Splitter } from '../components/Splitter';
import { KeybindingsEditor } from '../settings/KeybindingsEditor';
import { SettingsEditor } from '../settings/SettingsEditor';
import { useSetting } from '../settings/store';
import { useDrop, type DragPayload, type Point } from '../lib/drag';
import { resolveConflict } from './actions';
import { Breadcrumbs } from './Breadcrumbs';
import { CodeEditor } from './CodeEditor';
import { DiffEditor } from './DiffEditor';
import { getDocument, useDocuments } from './documents';
import { dropOnTabBar, TabBar } from './TabBar';
import { setSplitSizes, splitGroup, useTabs, type Group, type LayoutNode, type Tab } from './tabs';
import { Welcome } from './Welcome';

/** Dropping near the right or lower edge of an editor splits it. */
function dropOnContent(element: Element, drag: DragPayload, groupId: string, point: Point) {
  const box = element.getBoundingClientRect();
  const right = point.x > box.right - box.width / 4;
  const bottom = point.y > box.bottom - box.height / 4;
  let target = groupId;
  if (right || bottom) target = splitGroup(right ? 'row' : 'column', groupId) ?? groupId;
  dropOnTabBar(drag, target, Number.MAX_SAFE_INTEGER);
}

function ConflictBar({ docKey }: { docKey: string }) {
  const conflict = useDocuments((s) => !!s.conflicts[docKey]);
  const doc = getDocument(docKey);
  if (!conflict || !doc) return null;
  return (
    <div className="notice warning">
      <span>This file changed on disk while you had unsaved edits.</span>
      <button className="button small" onClick={() => void resolveConflict(doc)}>
        Resolve…
      </button>
    </div>
  );
}

function Content({ group, tab }: { group: Group; tab: Tab }) {
  switch (tab.kind) {
    case 'file':
      return <CodeEditor groupId={group.id} tab={tab} />;
    case 'diff':
      return <DiffEditor key={tab.id} tab={tab} />;
    case 'settings':
      return <SettingsEditor />;
    case 'keybindings':
      return <KeybindingsEditor />;
    case 'welcome':
      return <Welcome />;
    case 'extension':
      return <ExtensionPage key={tab.id} id={tab.detail!} />;
    case 'binary':
      return <p className="empty">{tab.detail}</p>;
  }
}

function EditorGroup({ groupId }: { groupId: string }) {
  const group = useTabs((s) => s.groups[groupId]);
  const focused = useTabs((s) => s.activeGroup === groupId);
  const single = useTabs((s) => s.layout.type === 'group');
  const breadcrumbs = useSetting<boolean>('workbench.breadcrumbs');
  const contentElement = useRef<HTMLDivElement | null>(null);
  const content = useDrop({
    accepts: ['tab', 'file'],
    drop: (drag, point) => dropOnContent(contentElement.current!, drag, groupId, point),
  });
  if (!group) return null;
  const tab = group.tabs.find((t) => t.id === group.active);
  return (
    <div
      className={`editor-group${focused && !single ? ' focused' : ''}`}
      data-group={groupId}
      onPointerDownCapture={() => {
        if (useTabs.getState().activeGroup !== groupId) useTabs.setState({ activeGroup: groupId });
      }}
    >
      {!single && <TabBar groupId={groupId} />}
      {breadcrumbs && tab?.kind === 'file' && tab.path && <Breadcrumbs path={tab.path} />}
      {tab?.docKey && <ConflictBar docKey={tab.docKey} />}
      <div
        className="editor-content"
        ref={(el) => {
          contentElement.current = el;
          content(el);
        }}
      >
        {tab ? <Content group={group} tab={tab} /> : <Welcome />}
      </div>
    </div>
  );
}

function Split({ node }: { node: Extract<LayoutNode, { type: 'split' }> }) {
  const ref = useRef<HTMLDivElement>(null);
  const start = useRef<number[]>([]);
  const total = node.sizes.reduce((a, b) => a + b, 0);
  const row = node.direction === 'row';
  return (
    <div className={`split ${node.direction}`} ref={ref}>
      {node.children.map((child, index) => (
        <div key={child.id} className="split-child" style={{ flexGrow: node.sizes[index] }}>
          {index > 0 && (
            <Splitter
              direction={row ? 'vertical' : 'horizontal'}
              onStart={() => (start.current = [...node.sizes])}
              onMove={(delta) => {
                const box = ref.current!.getBoundingClientRect();
                const change = (delta / (row ? box.width : box.height)) * total;
                const sizes = [...start.current];
                const pair = sizes[index - 1]! + sizes[index]!;
                const minimum = total * 0.1;
                sizes[index - 1] = Math.min(
                  pair - minimum,
                  Math.max(minimum, sizes[index - 1]! + change),
                );
                sizes[index] = pair - sizes[index - 1]!;
                setSplitSizes(node.id, sizes);
              }}
              onReset={() =>
                setSplitSizes(
                  node.id,
                  node.sizes.map(() => 1),
                )
              }
            />
          )}
          <Node node={child} />
        </div>
      ))}
    </div>
  );
}

function Node({ node }: { node: LayoutNode }) {
  return node.type === 'group' ? <EditorGroup groupId={node.id} /> : <Split node={node} />;
}

export function EditorArea() {
  const layout = useTabs((s) => s.layout);
  return (
    <main className={`editor-area${layout.type === 'group' ? ' single' : ''}`}>
      <DebugToolbar />
      <Node node={layout} />
    </main>
  );
}

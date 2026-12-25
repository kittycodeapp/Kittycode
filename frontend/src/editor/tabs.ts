/** Editor groups, their tabs and how the groups split the editor area. */
import { create } from 'zustand';

export type TabKind =
  'file' | 'diff' | 'settings' | 'keybindings' | 'welcome' | 'binary' | 'extension';

export interface DiffSpec {
  original: string;
  /** The open document on the right side, or plain text when it is not editable. */
  modifiedKey?: string;
  modified?: string;
  language: string;
}

export interface Tab {
  id: string;
  kind: TabKind;
  title: string;
  /** Document shown by file tabs. */
  docKey?: string;
  path?: string;
  /** A preview tab is replaced by the next preview instead of piling up. */
  preview?: boolean;
  detail?: string;
  diff?: DiffSpec;
}

export interface Group {
  id: string;
  tabs: Tab[];
  active: string | null;
}

export type Direction = 'row' | 'column';
export type LayoutNode =
  | { type: 'group'; id: string }
  | { type: 'split'; id: string; direction: Direction; children: LayoutNode[]; sizes: number[] };

export interface TabState {
  layout: LayoutNode;
  groups: Record<string, Group>;
  activeGroup: string;
  closed: Tab[];
}

let counter = 1;
const nextId = (prefix: string) => `${prefix}${++counter}`;

export function initialTabState(): TabState {
  return {
    layout: { type: 'group', id: 'g1' },
    groups: { g1: { id: 'g1', tabs: [], active: null } },
    activeGroup: 'g1',
    closed: [],
  };
}

export const useTabs = create<TabState>(() => initialTabState());

export function groupOrder(node: LayoutNode): string[] {
  return node.type === 'group' ? [node.id] : node.children.flatMap(groupOrder);
}

export function activeTab(state: TabState = useTabs.getState()): Tab | null {
  const group = state.groups[state.activeGroup];
  return group?.tabs.find((tab) => tab.id === group.active) ?? null;
}

export function allTabs(state: TabState = useTabs.getState()): Tab[] {
  return Object.values(state.groups).flatMap((group) => group.tabs);
}

function updateGroup(groupId: string, change: (group: Group) => Group) {
  useTabs.setState((state) => {
    const group = state.groups[groupId];
    return group ? { groups: { ...state.groups, [groupId]: change(group) } } : state;
  });
}

export function openTab(tab: Tab, options: { groupId?: string; preview?: boolean } = {}) {
  const groupId = options.groupId ?? useTabs.getState().activeGroup;
  updateGroup(groupId, (group) => {
    const existing = group.tabs.find((t) => t.id === tab.id);
    if (existing) {
      const tabs = group.tabs.map((t) =>
        t.id === tab.id ? { ...tab, preview: t.preview && options.preview === true } : t,
      );
      return { ...group, tabs, active: tab.id };
    }
    const entry = { ...tab, preview: options.preview === true };
    const previewAt = group.tabs.findIndex((t) => t.preview);
    const tabs = [...group.tabs];
    if (entry.preview && previewAt >= 0) tabs.splice(previewAt, 1, entry);
    else {
      const activeAt = tabs.findIndex((t) => t.id === group.active);
      tabs.splice(activeAt + 1 || tabs.length, 0, entry);
    }
    return { ...group, tabs, active: tab.id };
  });
  useTabs.setState({ activeGroup: groupId });
}

/** Adds a tab to the active group without switching to it. */
export function addBackgroundTab(tab: Tab) {
  if (allTabs().some((t) => t.id === tab.id)) return;
  updateGroup(useTabs.getState().activeGroup, (group) => ({
    ...group,
    tabs: [...group.tabs, tab],
    active: group.active ?? tab.id,
  }));
}

export function activateTab(groupId: string, tabId: string) {
  updateGroup(groupId, (group) => ({ ...group, active: tabId }));
  useTabs.setState({ activeGroup: groupId });
}

export function pinTab(groupId: string, tabId: string) {
  updateGroup(groupId, (group) => ({
    ...group,
    tabs: group.tabs.map((t) => (t.id === tabId ? { ...t, preview: false } : t)),
  }));
}

/** Removes `id` from the split tree, collapsing splits that keep a single child. */
function prune(node: LayoutNode, id: string): LayoutNode | null {
  if (node.type === 'group') return node.id === id ? null : node;
  const children: LayoutNode[] = [];
  const sizes: number[] = [];
  node.children.forEach((child, index) => {
    const kept = prune(child, id);
    if (kept) {
      children.push(kept);
      sizes.push(node.sizes[index]!);
    }
  });
  if (children.length === 1) return children[0]!;
  return children.length ? { ...node, children, sizes } : null;
}

export function closeGroup(groupId: string) {
  useTabs.setState((state) => {
    if (Object.keys(state.groups).length === 1) return state;
    const groups = { ...state.groups };
    delete groups[groupId];
    const order = groupOrder(state.layout);
    const at = order.indexOf(groupId);
    const neighbour = order[at - 1] ?? order[at + 1]!;
    return {
      groups,
      layout: prune(state.layout, groupId)!,
      activeGroup: state.activeGroup === groupId ? neighbour : state.activeGroup,
    };
  });
}

export function closeTab(groupId: string, tabId: string, remember = true) {
  const group = useTabs.getState().groups[groupId];
  const index = group?.tabs.findIndex((t) => t.id === tabId) ?? -1;
  if (!group || index < 0) return;
  const tab = group.tabs[index]!;
  const tabs = group.tabs.filter((t) => t.id !== tabId);
  const active =
    group.active === tabId ? ((tabs[index] ?? tabs[index - 1])?.id ?? null) : group.active;
  updateGroup(groupId, () => ({ ...group, tabs, active }));
  if (remember) useTabs.setState((s) => ({ closed: [...s.closed.slice(-19), tab] }));
  if (!tabs.length) closeGroup(groupId);
}

export function takeClosedTab(): Tab | undefined {
  const closed = useTabs.getState().closed;
  const tab = closed.at(-1);
  useTabs.setState({ closed: closed.slice(0, -1) });
  return tab;
}

function insertBeside(
  node: LayoutNode,
  target: string,
  added: LayoutNode,
  direction: Direction,
): LayoutNode {
  if (node.type === 'group') {
    if (node.id !== target) return node;
    return {
      type: 'split',
      id: nextId('s'),
      direction,
      children: [node, added],
      sizes: [1, 1],
    };
  }
  const at = node.children.findIndex((c) => c.type === 'group' && c.id === target);
  if (at >= 0 && node.direction === direction) {
    const half = node.sizes[at]! / 2;
    const children = [...node.children];
    const sizes = [...node.sizes];
    children.splice(at + 1, 0, added);
    sizes.splice(at, 1, half, half);
    return { ...node, children, sizes };
  }
  return { ...node, children: node.children.map((c) => insertBeside(c, target, added, direction)) };
}

/** Splits a group; the new one shows the same tab. */
export function splitGroup(direction: Direction, groupId = useTabs.getState().activeGroup) {
  const source = useTabs.getState().groups[groupId];
  const tab = source?.tabs.find((t) => t.id === source.active);
  if (!source) return null;
  const id = nextId('g');
  useTabs.setState((state) => ({
    groups: {
      ...state.groups,
      [id]: { id, tabs: tab ? [{ ...tab, preview: false }] : [], active: tab?.id ?? null },
    },
    layout: insertBeside(state.layout, groupId, { type: 'group', id }, direction),
    activeGroup: id,
  }));
  return id;
}

export function moveTab(from: string, tabId: string, to: string, index: number) {
  const source = useTabs.getState().groups[from];
  const tab = source?.tabs.find((t) => t.id === tabId);
  if (!source || !tab || !useTabs.getState().groups[to]) return;
  if (from === to) {
    updateGroup(to, (group) => {
      const old = group.tabs.findIndex((t) => t.id === tabId);
      const tabs = group.tabs.filter((t) => t.id !== tabId);
      tabs.splice(index > old ? index - 1 : index, 0, { ...tab, preview: false });
      return { ...group, tabs, active: tabId };
    });
  } else {
    updateGroup(to, (group) => {
      const tabs = group.tabs.filter((t) => t.id !== tabId);
      tabs.splice(index, 0, { ...tab, preview: false });
      return { ...group, tabs, active: tabId };
    });
    closeTab(from, tabId, false);
  }
  useTabs.setState({ activeGroup: to });
}

export function setSplitSizes(splitId: string, sizes: number[]) {
  const apply = (node: LayoutNode): LayoutNode => {
    if (node.type === 'group') return node;
    return node.id === splitId
      ? { ...node, sizes }
      : { ...node, children: node.children.map(apply) };
  };
  useTabs.setState((state) => ({ layout: apply(state.layout) }));
}

export function replaceTab(tabId: string, next: Tab) {
  useTabs.setState((state) => ({
    groups: Object.fromEntries(
      Object.entries(state.groups).map(([id, group]) => [
        id,
        {
          ...group,
          tabs: group.tabs.map((t) => (t.id === tabId ? next : t)),
          active: group.active === tabId ? next.id : group.active,
        },
      ]),
    ),
  }));
}

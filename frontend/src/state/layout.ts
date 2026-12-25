/** Which views live in the side bar and in the panel, and how large those are. */
import { create } from 'zustand';
import { api } from '../ipc';

export const VIEW_IDS = [
  'explorer',
  'search',
  'scm',
  'debug',
  'extensions',
  'agents',
  'terminal',
  'problems',
  'output',
  'debugConsole',
] as const;
export type ViewId = (typeof VIEW_IDS)[number];
export type Container = 'sidebar' | 'panel';

export interface LayoutState {
  views: Record<Container, ViewId[]>;
  active: Record<Container, ViewId>;
  visible: Record<Container, boolean>;
  /** `agents` is the side bar's width while it shows the agents, which need more room. */
  size: { sidebar: number; agents: number; panel: number; panelRight: number };
  maximized: boolean;
}

export const defaultLayout = (): LayoutState => ({
  views: {
    sidebar: ['explorer', 'search', 'scm', 'debug', 'extensions', 'agents'],
    panel: ['terminal', 'problems', 'output', 'debugConsole'],
  },
  active: { sidebar: 'explorer', panel: 'terminal' },
  visible: { sidebar: true, panel: false },
  size: { sidebar: 270, agents: 440, panel: 250, panelRight: 420 },
  maximized: false,
});

export const useLayout = create<LayoutState>(() => defaultLayout());

export function containerOf(view: ViewId, state = useLayout.getState()): Container {
  return state.views.panel.includes(view) ? 'panel' : 'sidebar';
}

export function showView(view: ViewId): void {
  const container = containerOf(view);
  useLayout.setState((state) => ({
    active: { ...state.active, [container]: view },
    visible: { ...state.visible, [container]: true },
  }));
}

export function isViewVisible(view: ViewId): boolean {
  const state = useLayout.getState();
  const container = containerOf(view, state);
  return state.visible[container] && state.active[container] === view;
}

/** Activity bar behaviour: clicking the active view's icon hides the container. */
export function toggleView(view: ViewId): void {
  if (isViewVisible(view)) toggleContainer(containerOf(view), false);
  else showView(view);
}

export function toggleContainer(container: Container, visible?: boolean): void {
  useLayout.setState((state) => ({
    visible: { ...state.visible, [container]: visible ?? !state.visible[container] },
    maximized: container === 'panel' ? false : state.maximized,
  }));
}

export function moveView(view: ViewId, to: Container, before?: ViewId): void {
  useLayout.setState((state) => {
    const from = containerOf(view, state);
    // Neither container may become empty, or there would be nothing left to drop onto.
    if (from !== to && state.views[from].length === 1) return state;
    const views = {
      sidebar: state.views.sidebar.filter((v) => v !== view),
      panel: state.views.panel.filter((v) => v !== view),
    };
    const at = before && before !== view ? views[to].indexOf(before) : -1;
    views[to].splice(at >= 0 ? at : views[to].length, 0, view);
    const active = { ...state.active, [to]: view };
    if (from !== to && state.active[from] === view) active[from] = views[from][0]!;
    return { views, active, visible: { ...state.visible, [to]: true } };
  });
}

/** Restores a saved layout, ignoring anything that no longer makes sense. */
export function mergeLayout(saved: unknown): LayoutState {
  const base = defaultLayout();
  const value = (saved ?? {}) as Partial<LayoutState>;
  const known = (ids: unknown) =>
    Array.isArray(ids) ? ids.filter((id): id is ViewId => VIEW_IDS.includes(id as ViewId)) : [];
  const sidebar = known(value.views?.sidebar);
  const panel = known(value.views?.panel).filter((v) => !sidebar.includes(v));
  // Views added by an update appear in their default container.
  for (const view of VIEW_IDS) {
    if (!sidebar.includes(view) && !panel.includes(view))
      (base.views.panel.includes(view) ? panel : sidebar).push(view);
  }
  if (!sidebar.length || !panel.length) return base;
  const pick = (container: Container, list: ViewId[]) =>
    value.active && list.includes(value.active[container]) ? value.active[container] : list[0]!;
  const size = (n: unknown, fallback: number) =>
    typeof n === 'number' && n >= 120 && n <= 1600 ? n : fallback;
  return {
    views: { sidebar, panel },
    active: { sidebar: pick('sidebar', sidebar), panel: pick('panel', panel) },
    visible: {
      sidebar: value.visible?.sidebar ?? base.visible.sidebar,
      panel: value.visible?.panel ?? base.visible.panel,
    },
    size: {
      sidebar: size(value.size?.sidebar, base.size.sidebar),
      agents: size(value.size?.agents, base.size.agents),
      panel: size(value.size?.panel, base.size.panel),
      panelRight: size(value.size?.panelRight, base.size.panelRight),
    },
    maximized: false,
  };
}

export async function persistLayout(): Promise<() => void> {
  try {
    const saved = await api.kvGet('layout');
    if (saved) useLayout.setState(mergeLayout(JSON.parse(saved)));
  } catch (error) {
    console.warn('layout not restored', error);
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  return useLayout.subscribe((state) => {
    clearTimeout(timer);
    timer = setTimeout(() => void api.kvSet('layout', JSON.stringify(state)), 400);
  });
}

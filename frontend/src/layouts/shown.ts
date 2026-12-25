/** Some views are there only while the extension that switches them on is. */
import { useAgentsEnabled } from '../agents/enabled';
import { useLayout, type ViewId } from '../state/layout';

export function useViewShown(): (id: ViewId) => boolean {
  const agents = useAgentsEnabled();
  return (id) => id !== 'agents' || agents;
}

/** What the side bar holds: the chosen view, unless that one is gone. */
export function useSideView(): ViewId {
  const shown = useViewShown();
  const active = useLayout((state) => state.active.sidebar);
  return shown(active) ? active : 'explorer';
}

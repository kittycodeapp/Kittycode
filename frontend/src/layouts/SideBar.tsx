import { useLayout } from '../state/layout';
import { VIEWS } from './ViewHost';

export function SideBar() {
  const active = useLayout((state) => state.active.sidebar);
  const definition = VIEWS[active] ?? VIEWS.explorer!;
  const { component: View, actions: Actions, title } = definition;
  return (
    <aside className="sidebar" aria-label={title}>
      <header className="view-header">
        <h2>{title}</h2>
        <div className="view-actions">{Actions && <Actions />}</div>
      </header>
      <div className="view-body">
        <View />
      </div>
    </aside>
  );
}

import { ActivityBar } from './ActivityBar';
import { useSideView } from './shown';
import { VIEWS } from './ViewHost';

export function SideBar() {
  const active = useSideView();
  const definition = VIEWS[active] ?? VIEWS.explorer!;
  const { component: View, actions: Actions, title } = definition;
  return (
    <aside className="sidebar" aria-label={title}>
      <ActivityBar />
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

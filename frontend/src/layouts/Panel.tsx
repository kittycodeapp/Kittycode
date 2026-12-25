import { ChevronDown, Maximize2, Minimize2 } from 'lucide-react';
import { IconButton } from '../components/IconButton';
import { beginDrag, useDrop } from '../lib/drag';
import { moveView, toggleContainer, useLayout, type ViewId } from '../state/layout';
import { useProblemCount } from '../state/problems';
import { useViewShown } from './shown';
import { VIEWS } from './ViewHost';
import { VIEW_META } from './views';

function PanelTab({ id, active }: { id: ViewId; active: boolean }) {
  const count = useProblemCount();
  const drop = useDrop({
    accepts: ['view'],
    drop: (drag) => moveView(drag.data.view as ViewId, 'panel', id),
  });
  return (
    <button
      ref={drop}
      role="tab"
      aria-selected={active}
      className={`panel-tab${active ? ' active' : ''}`}
      onPointerDown={(e) =>
        beginDrag(e, { kind: 'view', label: VIEW_META[id].title, data: { view: id } })
      }
      onClick={() => useLayout.setState((s) => ({ active: { ...s.active, panel: id } }))}
    >
      {VIEW_META[id].title}
      {id === 'problems' && count.errors + count.warnings > 0 && (
        <span className="badge">{count.errors + count.warnings}</span>
      )}
    </button>
  );
}

export function Panel() {
  const views = useLayout((state) => state.views.panel);
  const shown = useViewShown();
  const chosen = useLayout((state) => state.active.panel);
  const active = shown(chosen) ? chosen : 'terminal';
  const maximized = useLayout((state) => state.maximized);
  const { component: View, actions: Actions, title } = VIEWS[active] ?? VIEWS.terminal!;
  const drop = useDrop({
    accepts: ['view'],
    drop: (drag) => moveView(drag.data.view as ViewId, 'panel'),
  });
  return (
    <section className="panel" aria-label={title}>
      <header className="panel-header">
        <div className="panel-tabs" role="tablist" ref={drop}>
          {views
            .filter((id) => VIEWS[id] && shown(id))
            .map((id) => (
              <PanelTab key={id} id={id} active={id === active} />
            ))}
        </div>
        <div className="view-actions">
          {Actions && <Actions />}
          <IconButton
            icon={maximized ? Minimize2 : Maximize2}
            label={maximized ? 'Restore panel' : 'Maximize panel'}
            onClick={() => useLayout.setState({ maximized: !maximized })}
          />
          <IconButton
            icon={ChevronDown}
            label="Hide panel"
            onClick={() => toggleContainer('panel', false)}
          />
        </div>
      </header>
      <div className="view-body">
        <View />
      </div>
    </section>
  );
}

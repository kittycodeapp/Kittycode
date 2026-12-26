import { Settings } from 'lucide-react';
import { executeCommand } from '../commands/registry';
import { IconButton } from '../components/IconButton';
import { beginDrag, useDrop } from '../lib/drag';
import { useGit } from '../git/store';
import { moveView, showView, useLayout, type ViewId } from '../state/layout';
import { showMenu } from '../state/ui';
import { useViewShown } from './shown';
import { VIEWS } from './ViewHost';
import { VIEW_META } from './views';

function Item({ id }: { id: ViewId }) {
  const active = useLayout((s) => s.visible.sidebar && s.active.sidebar === id);
  const changes = useGit((s) => (id === 'scm' ? (s.status?.entries.length ?? 0) : 0));
  const drop = useDrop({
    accepts: ['view'],
    drop: (drag) => moveView(drag.data.view as ViewId, 'sidebar', id),
  });
  const { icon: Icon, title } = VIEW_META[id];
  return (
    <button
      ref={drop}
      className={`activity-item${active ? ' active' : ''}`}
      title={title}
      aria-label={title}
      aria-pressed={active}
      data-view={id}
      onPointerDown={(e) => beginDrag(e, { kind: 'view', label: title, data: { view: id } })}
      onClick={() => showView(id)}
    >
      <Icon size={18} strokeWidth={1.75} />
      {changes > 0 && <span className="badge">{changes > 99 ? '99+' : changes}</span>}
    </button>
  );
}

/** The switcher for the side bar's views, at its top. */
export function ActivityBar() {
  const views = useLayout((state) => state.views.sidebar);
  const shown = useViewShown();
  const drop = useDrop({
    accepts: ['view'],
    drop: (drag) => moveView(drag.data.view as ViewId, 'sidebar'),
  });
  return (
    <nav className="activity-bar" aria-label="Views" ref={drop}>
      {views
        .filter((id) => VIEWS[id] && shown(id))
        .map((id) => (
          <Item key={id} id={id} />
        ))}
      <div className="spacer" />
      <IconButton
        icon={Settings}
        size={18}
        label="Manage"
        onClick={(e) =>
          showMenu(e, [
            {
              label: 'Command Palette…',
              run: () => void executeCommand('workbench.action.showCommands'),
            },
            { label: 'Settings', run: () => void executeCommand('workbench.action.openSettings') },
            {
              label: 'Keyboard Shortcuts',
              run: () => void executeCommand('workbench.action.openGlobalKeybindings'),
            },
            {
              label: 'Color Theme…',
              run: () => void executeCommand('workbench.action.selectTheme'),
            },
          ])
        }
      />
    </nav>
  );
}

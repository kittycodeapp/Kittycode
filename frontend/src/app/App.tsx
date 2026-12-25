import { useRef } from 'react';
import { Overlays } from '../components/Overlays';
import { Splitter } from '../components/Splitter';
import { EditorArea } from '../editor/EditorArea';
import { ActivityBar } from '../layouts/ActivityBar';
import { Panel } from '../layouts/Panel';
import { useSideView } from '../layouts/shown';
import { SideBar } from '../layouts/SideBar';
import { StatusBar } from '../layouts/StatusBar';
import { TitleBar } from '../layouts/TitleBar';
import { Palette } from '../palette/Palette';
import { useSetting } from '../settings/store';
import { defaultLayout, toggleContainer, useLayout } from '../state/layout';

type Size = keyof ReturnType<typeof defaultLayout>['size'];

/** A splitter that resizes the side bar or panel; dragging it far enough hides the container. */
function Resizer({ size, vertical, sign }: { size: Size; vertical: boolean; sign: 1 | -1 }) {
  const start = useRef(0);
  const container = size === 'sidebar' || size === 'agents' ? 'sidebar' : 'panel';
  return (
    <Splitter
      direction={vertical ? 'vertical' : 'horizontal'}
      onStart={() => (start.current = useLayout.getState().size[size])}
      onMove={(delta) => {
        const next = start.current + delta * sign;
        if (next < 80) return toggleContainer(container, false);
        const limit = (vertical ? window.innerWidth : window.innerHeight) - 200;
        useLayout.setState((s) => ({
          size: { ...s.size, [size]: Math.round(Math.min(limit, Math.max(140, next))) },
          visible: { ...s.visible, [container]: true },
        }));
      }}
      onReset={() =>
        useLayout.setState((s) => ({ size: { ...s.size, [size]: defaultLayout().size[size] } }))
      }
    />
  );
}

export function App({ mac }: { mac: boolean }) {
  const { visible, size, maximized } = useLayout();
  const sideRight = useSetting<string>('workbench.sideBarPosition') === 'right';
  const panelRight = useSetting<string>('workbench.panelPosition') === 'right';
  const statusBar = useSetting<boolean>('workbench.statusBar');
  // The agents' programs need more columns than a list of files does.
  const sideWidth = useSideView() === 'agents' ? 'agents' : 'sidebar';

  const sidebar = visible.sidebar && (
    <>
      {sideRight && <Resizer size={sideWidth} vertical sign={-1} />}
      <div className="sidebar-slot" style={{ width: size[sideWidth] }}>
        <SideBar />
      </div>
      {!sideRight && <Resizer size={sideWidth} vertical sign={1} />}
    </>
  );
  const panelSize = panelRight ? size.panelRight : size.panel;

  return (
    <div className="app">
      <TitleBar mac={mac} />
      <div className={`workbench${sideRight ? ' side-right' : ''}`}>
        <ActivityBar />
        {sidebar}
        <div className={`center${panelRight ? ' panel-right' : ''}`}>
          <div className="center-editor" hidden={visible.panel && maximized}>
            <EditorArea />
          </div>
          {visible.panel && (
            <>
              {!maximized && (
                <Resizer
                  size={panelRight ? 'panelRight' : 'panel'}
                  vertical={panelRight}
                  sign={-1}
                />
              )}
              <div
                className="panel-slot"
                style={
                  maximized
                    ? { flex: 1 }
                    : panelRight
                      ? { width: panelSize }
                      : { height: panelSize }
                }
              >
                <Panel />
              </div>
            </>
          )}
        </div>
      </div>
      {statusBar && <StatusBar />}
      <Palette />
      <Overlays />
    </div>
  );
}

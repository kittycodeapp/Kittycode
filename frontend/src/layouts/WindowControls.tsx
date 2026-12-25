/** Minimize, maximize and close, for a window without a frame of the system's own. */
import { getCurrentWindow } from '@tauri-apps/api/window';
import { Copy, Minus, Square, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { reportError } from '../state/ui';

export function WindowControls() {
  const [frameless, setFrameless] = useState(false);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const window = getCurrentWindow();
    const update = () => void window.isMaximized().then(setMaximized, () => {});
    window.isDecorated().then(
      (decorated) => setFrameless(decorated === false),
      () => {},
    );
    update();
    const listening = window.onResized(update);
    return () => void listening.then((stop) => stop());
  }, []);

  if (!frameless) return null;
  const run = (action: () => Promise<void>) => () =>
    void action().catch((error: unknown) => reportError(error, 'Window'));
  return (
    <div className="window-controls">
      <button aria-label="Minimize" onClick={run(() => getCurrentWindow().minimize())}>
        <Minus size={15} />
      </button>
      <button
        aria-label={maximized ? 'Restore' : 'Maximize'}
        onClick={run(() => getCurrentWindow().toggleMaximize())}
      >
        {maximized ? <Copy size={12} className="restore" /> : <Square size={12} />}
      </button>
      {/* `close`, not `destroy`: unsaved files are still asked about. */}
      <button className="close" aria-label="Close" onClick={run(() => getCurrentWindow().close())}>
        <X size={16} />
      </button>
    </div>
  );
}

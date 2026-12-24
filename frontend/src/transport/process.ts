/** A transport over a process that the backend starts and frames. */
import { api, type LaunchSpec } from '../ipc';
import type { Transport } from './transport';

export async function startProcess(
  spec: LaunchSpec,
  onLog: (line: string) => void,
): Promise<Transport> {
  let message: (text: string) => void = () => {};
  let closed: (reason: string) => void = () => {};
  let ended: string | null = null;
  // Events can arrive before anyone listens, so they are held back until then.
  const early: string[] = [];
  let listening = false;

  const id = await api.processStart(spec, (event) => {
    if (event.type === 'message') {
      if (listening) message(event.data);
      else early.push(event.data);
    } else if (event.type === 'log') onLog(event.data);
    else {
      ended = `the process exited${event.data === null ? '' : ` with code ${event.data}`}`;
      closed(ended);
    }
  });

  // Sends are chained: parallel IPC calls could reorder protocol messages.
  let queue = Promise.resolve();
  return {
    send(text) {
      queue = queue
        .then(() => api.processSend(id, text))
        .catch((error: unknown) => onLog(`send failed: ${String(error)}`));
    },
    onMessage(listener) {
      message = listener;
      listening = true;
      for (const text of early.splice(0)) listener(text);
    },
    onClose(listener) {
      closed = listener;
      if (ended) listener(ended);
    },
    close() {
      void api.processStop(id).catch(() => {});
    },
  };
}

/** Runs JavaScript typed or stored in the demo in a worker, away from the page. */
const WORKER = `
const show = (value) => typeof value === 'string' ? value : JSON.stringify(value);
const print = (...values) => postMessage({ text: values.map(show).join(' ') + '\\n' });
self.console = { log: print, info: print, warn: print, error: print, debug: print };
onmessage = async ({ data }) => {
  const AsyncFunction = (async () => {}).constructor;
  try {
    await new AsyncFunction(data)();
    postMessage({ code: 0 });
  } catch (error) {
    print(String(error));
    postMessage({ code: 1 });
  }
};
`;

/** A script that never ends would leave the terminal waiting. */
const PATIENCE = 3000;

export function runScript(code: string, output: (text: string) => void): Promise<number> {
  return new Promise((done) => {
    const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }));
    const worker = new Worker(url);
    let printed = 0;
    const finish = (status: number) => {
      clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(url);
      done(status);
    };
    const timer = setTimeout(() => {
      output('stopped after 3 seconds\n');
      finish(124);
    }, PATIENCE);
    worker.onmessage = ({ data }: MessageEvent<{ text?: string; code?: number }>) => {
      // A loop that prints must not fill the memory of the tab.
      if (data.text !== undefined && ++printed <= 500) output(data.text);
      if (data.code !== undefined) finish(data.code);
    };
    worker.onerror = (event) => {
      output(`${event.message}\n`);
      finish(1);
    };
    worker.postMessage(code);
  });
}

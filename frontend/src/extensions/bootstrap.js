/*
 * The first part of every extension worker. It takes away everything that reaches the
 * network, storage or new threads, and offers `purrsmith`, whose calls are messages to the
 * host. The host decides what an extension may do; nothing here is relied on for that.
 */
(() => {
  const post = self.postMessage.bind(self);
  const listen = self.addEventListener.bind(self);

  const removed = [
    'fetch',
    'XMLHttpRequest',
    'WebSocket',
    'WebSocketStream',
    'WebTransport',
    'EventSource',
    'Worker',
    'SharedWorker',
    'RTCPeerConnection',
    'BroadcastChannel',
    'MessageChannel',
    'importScripts',
    'indexedDB',
    'caches',
    'cookieStore',
    'navigator',
    'Notification',
    'FontFace',
    'fonts',
  ];
  for (let scope = self; scope; scope = Object.getPrototypeOf(scope)) {
    for (const name of removed) {
      if (!Object.prototype.hasOwnProperty.call(scope, name)) continue;
      try {
        Object.defineProperty(scope, name, {
          value: undefined,
          writable: false,
          configurable: false,
        });
      } catch {
        delete scope[name];
      }
    }
  }

  let nextRequest = 0;
  const pending = new Map();
  const commands = new Map();
  const listeners = new Map();

  const request = (method, ...params) =>
    new Promise((resolve, reject) => {
      const id = ++nextRequest;
      pending.set(id, { resolve, reject });
      post({ type: 'request', id, method, params });
    });

  const format = (values) =>
    values
      .map((value) => {
        if (typeof value === 'string') return value;
        try {
          return JSON.stringify(value) ?? String(value);
        } catch {
          return String(value);
        }
      })
      .join(' ');
  for (const level of ['log', 'info', 'warn', 'error', 'debug'])
    console[level] = (...values) => post({ type: 'log', text: format(values) });

  const purrsmith = Object.freeze({
    commands: Object.freeze({
      registerCommand(id, run) {
        commands.set(id, run);
        return { dispose: () => commands.delete(id) };
      },
    }),
    window: Object.freeze({
      showInformationMessage: (text) => request('window.showMessage', 'info', String(text)),
      showWarningMessage: (text) => request('window.showMessage', 'warning', String(text)),
      showErrorMessage: (text) => request('window.showMessage', 'error', String(text)),
    }),
    editor: Object.freeze({
      getActiveDocument: () => request('editor.getActiveDocument'),
      replaceSelection: (text) => request('editor.replaceSelection', String(text)),
      replaceDocument: (text) => request('editor.replaceDocument', String(text)),
    }),
    workspace: Object.freeze({
      readFile: (path) => request('workspace.readFile', String(path)),
      writeFile: (path, content) => request('workspace.writeFile', String(path), String(content)),
    }),
    configuration: Object.freeze({
      get: (key) => request('configuration.get', String(key)),
    }),
    events: Object.freeze({
      onDidSaveDocument(listener) {
        const list = listeners.get('didSaveDocument') ?? [];
        list.push(listener);
        listeners.set('didSaveDocument', list);
        request('events.subscribe', 'didSaveDocument').catch((error) =>
          console.error(error.message),
        );
        return { dispose: () => list.splice(list.indexOf(listener), 1) };
      },
    }),
  });

  let activation = null;

  const execute = async ({ id, command }) => {
    try {
      await activation;
      const run = commands.get(command);
      if (!run) throw new Error(`the extension did not register "${command}"`);
      await run();
      post({ type: 'done', id });
    } catch (error) {
      post({ type: 'done', id, error: String(error?.message ?? error) });
    }
  };

  listen('message', ({ data }) => {
    if (data.type === 'response') {
      const waiting = pending.get(data.id);
      pending.delete(data.id);
      if (data.error === undefined) waiting?.resolve(data.result);
      else waiting?.reject(new Error(data.error));
    } else if (data.type === 'execute') void execute(data);
    else if (data.type === 'event')
      for (const listener of listeners.get(data.name) ?? [])
        Promise.resolve()
          .then(() => listener(data.payload))
          .catch((error) => console.error(String(error?.message ?? error)));
  });

  Object.defineProperty(self, 'purrsmith', { value: purrsmith });
  Object.defineProperty(self, '__activate', {
    value(exports) {
      activation = Promise.resolve()
        .then(() => exports.activate?.({ subscriptions: [] }))
        .then(
          () => post({ type: 'activated' }),
          (error) => {
            post({ type: 'failed', error: String(error?.message ?? error) });
            throw error;
          },
        );
      activation.catch(() => {});
    },
  });
})();

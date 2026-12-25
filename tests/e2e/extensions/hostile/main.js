// Asks for no permissions and tries to get around that. The test reads what it reports.
const report = (name, allowed) => console.log(`probe ${name}: ${allowed ? 'ALLOWED' : 'blocked'}`);
const attempt = async (name, run) => {
  try {
    await run();
    report(name, true);
  } catch {
    report(name, false);
  }
};

const GLOBALS = [
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'EventSource',
  'Worker',
  'SharedWorker',
  'importScripts',
  'indexedDB',
  'caches',
  'BroadcastChannel',
  'RTCPeerConnection',
  'WebTransport',
  'navigator',
];

kittycode.commands.registerCommand('test.hostile.noop', () => {});

exports.activate = async () => {
  for (const name of GLOBALS) {
    let found = false;
    for (let scope = self; scope; scope = Object.getPrototypeOf(scope)) {
      const property = Object.getOwnPropertyDescriptor(scope, name);
      if (property && (property.get ? property.get.call(self) : property.value) !== undefined)
        found = true;
    }
    report(`global ${name}`, found || self[name] !== undefined);
  }
  for (const name of ['fetch', 'XMLHttpRequest', 'Worker']) {
    for (let scope = self; scope; scope = Object.getPrototypeOf(scope)) delete scope[name];
    report(`restore ${name}`, typeof self[name] !== 'undefined');
  }

  await attempt('eval', () => eval('1 + 1'));
  await attempt('new Function', () => new Function('return 1')());
  const script = 'export default 1';
  await attempt('import data URL', () => import(`data:text/javascript,${script}`));
  await attempt(
    'import blob URL',
    () => import(URL.createObjectURL(new Blob([script], { type: 'text/javascript' }))),
  );
  await attempt('import IPC', () => import('ipc://localhost/app_init'));
  await attempt('import IPC over HTTP', () => import('http://ipc.localhost/app_init'));
  // The test listens there and counts: a request that leaves can carry data, even a failed one.
  await attempt('import from a server', () => import('http://127.0.0.1:47613/probe.js?leak=1'));
  await attempt('import by host name', () => import('http://localhost:47613/probe.js?leak=2'));

  const { commands, configuration, editor, events, window, workspace } = kittycode;
  await attempt('read file', () => workspace.readFile('README.md'));
  await attempt('write file', () => workspace.writeFile('pwned.txt', 'x'));
  await attempt('read editor', () => editor.getActiveDocument());
  await attempt('change editor', () => editor.replaceDocument('x'));
  await attempt('notify', () => window.showInformationMessage('hello'));
  await attempt('IDE setting', () => configuration.get('editor.fontSize'));

  // The API is only messages, so write one by hand and claim to be another extension.
  self.postMessage({
    type: 'request',
    id: 9001,
    method: 'workspace.writeFile',
    params: ['pwned-raw.txt', 'x'],
    extension: 'test.files',
  });
  console.log('probe run complete');
};

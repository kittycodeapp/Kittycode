/** Starts the IDE: loads settings, wires the features together and opens the workspace. */
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import * as monaco from 'monaco-editor';
import { installKeyHandler, loadKeybindings } from '../commands/service';
import { executeCommand } from '../commands/registry';
import { confirmClose, openFile } from '../editor/actions';
import { documentOpened, isDirty, useDocuments, writeDocument } from '../editor/documents';
import { setupMonaco } from '../editor/setup';
import { initExplorer } from '../explorer/store';
import { initDebugEditor } from '../debug/editor';
import { initDebugger, isDebugging } from '../debug/store';
import { initGitEditor } from '../git/editor';
import { initGit } from '../git/store';
import { takeMarketRequests } from '../extensions/market';
import { initExtensions, refreshExtensions } from '../extensions/store';
import { initAgents } from '../agents/store';
import { initLanguageServers } from '../lsp/manager';
import { initPresence } from '../presence';
import { initSearch } from '../search/store';
import { useAbout } from '../about';
import { api, type AppInfo } from '../ipc';
import type { Platform } from '../commands/keys';
import { loadSettings, reloadSettings, setting, useSettings } from '../settings/store';
import { persistLayout } from '../state/layout';
import { watchMarkers } from '../state/problems';
import { reportError } from '../state/ui';
import { setRoots } from '../state/workspace';
import { initTerminals } from '../terminal/store';
import { applyTheme } from '../themes/apply';
import { initUpdates } from '../update';
import { registerWorkbenchCommands } from './commands';
import { initSession } from './session';
import { loadFont, remeasureWhenFontsLoad } from '../lib/fonts';
import { fromNative, uriPath } from '../lib/paths';

function applyAppearance() {
  const root = document.documentElement;
  root.style.setProperty('--ui-font-size', `${setting.number('workbench.uiFontSize')}px`);
  root.classList.toggle('no-glass', !setting.boolean('workbench.glassEffects'));
  root.classList.toggle('no-motion', !setting.boolean('workbench.animations'));
  applyTheme(setting.string('workbench.colorTheme'));
}

function autoSave() {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  documentOpened.on((doc) => {
    doc.model.onDidChangeContent(() => {
      if (setting.string('files.autoSave') !== 'afterDelay' || !doc.path) return;
      clearTimeout(timers.get(doc.key));
      timers.set(
        doc.key,
        setTimeout(() => {
          timers.delete(doc.key);
          // A conflict with the disk is left to the user.
          if (
            !doc.model.isDisposed() &&
            isDirty(doc.key) &&
            !useDocuments.getState().conflicts[doc.key]
          )
            void writeDocument(doc).catch((error: unknown) => reportError(error, 'Auto save'));
        }, setting.number('files.autoSaveDelay')),
      );
    });
  });
}

async function wireWindow(platform: Platform) {
  const webview = getCurrentWebviewWindow();
  await webview.listen<'settings' | 'keybindings'>('config-changed', ({ payload }) => {
    void (payload === 'settings' ? reloadSettings() : loadKeybindings(platform));
  });
  await webview.listen('extensions-changed', () => void refreshExtensions());
  await webview.listen('market-requested', takeMarketRequests);
  await webview.listen<string>('menu-command', (event) => void executeCommand(event.payload));
  await getCurrentWindow().onCloseRequested(async (event) => {
    if (!(await confirmClose())) event.preventDefault();
  });
  await getCurrentWebview().onDragDropEvent((event) => {
    if (event.payload.type !== 'drop') return;
    const paths = event.payload.paths.map(fromNative);
    void (async () => {
      for (const path of paths) {
        if (await api.isDir(path)) return setRoots([path]);
        await openFile(path);
      }
    })().catch(reportError);
  });
}

export async function bootstrap(): Promise<AppInfo> {
  const info = await api.appInit();
  useAbout.setState({ info });
  const platform = info.platform === 'macos' ? 'mac' : 'other';
  const primary = getCurrentWindow().label === 'main';

  setupMonaco();
  // Clicking "Go to Definition" into another file opens it in a tab.
  monaco.editor.registerEditorOpener({
    openCodeEditor(_source, resource, selection) {
      if (resource.scheme !== 'file') return false;
      const at =
        selection && 'startLineNumber' in selection
          ? {
              line: selection.startLineNumber,
              column: selection.startColumn,
              endColumn: selection.endColumn,
            }
          : selection
            ? { line: selection.lineNumber, column: selection.column }
            : {};
      void openFile(uriPath(resource), at);
      return true;
    },
  });

  await loadSettings();
  // Before the first editor or terminal measures it.
  remeasureWhenFontsLoad();
  await loadFont(setting.string('editor.fontFamily'));
  applyAppearance();
  useSettings.subscribe(applyAppearance);
  await loadKeybindings(platform);
  registerWorkbenchCommands();
  installKeyHandler(isDebugging);
  watchMarkers();
  autoSave();
  initExplorer();
  initGit();
  initGitEditor();
  initDebugEditor();
  await initDebugger();
  initSearch();
  initTerminals();
  initAgents();
  initSession(primary);
  initUpdates(primary, info.version);
  await initLanguageServers();
  await initExtensions();
  initPresence();
  await persistLayout();
  await wireWindow(platform);

  const zoom = Number(localStorage.getItem('kittycode.zoom') ?? 1);
  if (zoom !== 1) await getCurrentWebview().setZoom(zoom);

  let folders = info.initialFolders;
  if (!folders.length && primary) {
    try {
      folders = JSON.parse((await api.kvGet('lastWorkspace')) ?? '[]') as string[];
    } catch {
      folders = [];
    }
  }
  const existing = [];
  for (const folder of folders) if (await api.isDir(folder)) existing.push(folder);
  const opened = existing.length ? setRoots(existing) : Promise.resolve();
  // A link may be what started the app. Ask after the folder, which may have its own question.
  void opened.then(takeMarketRequests);
  return info;
}

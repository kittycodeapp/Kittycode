/** Tells the backend what the Discord profile should show for the window in front. */
import * as monaco from 'monaco-editor';
import { activeEditor, cursorMoved } from '../editor/instances';
import { languageName } from '../editor/languages';
import { activeTab, useTabs } from '../editor/tabs';
import { api } from '../ipc';
import { uriPath } from '../lib/paths';
import { setting, useSettings } from '../settings/store';
import { errorCount, useProblems } from '../state/problems';
import { useWorkspace } from '../state/workspace';
import { describe } from './describe';

/** Typing moves the cursor many times a second; one report a second is plenty. */
const DELAY = 1000;

function current() {
  if (!setting.boolean('privacy.discordPresence')) return null;
  const editor = activeTab()?.kind === 'file' ? activeEditor() : undefined;
  const model = editor?.getModel();
  const path = model && model.uri.scheme === 'file' ? uriPath(model.uri) : null;
  return describe({
    roots: useWorkspace.getState().roots,
    showFolder: setting.boolean('privacy.discordFolderName'),
    showFileName: setting.boolean('privacy.discordFileName'),
    errors: setting.boolean('privacy.discordErrorCount') ? errorCount() : null,
    theme: setting.string('workbench.colorTheme'),
    glassColor: setting.string('workbench.liquidGlass.color'),
    file: model
      ? {
          path,
          language: model.getLanguageId(),
          languageName: languageName(path, model.getLanguageId()),
          line: editor!.getPosition()?.lineNumber ?? 1,
          lines: model.getLineCount(),
        }
      : null,
  });
}

export function initPresence(): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const report = () => {
    timer = undefined;
    void api
      .presenceSet(setting.string('privacy.discordApplicationId').trim(), current())
      .catch((error: unknown) => console.warn(error));
  };
  // Only the window the user works in speaks; switching it off counts from anywhere.
  const changed = () => {
    if (document.hasFocus() || !setting.boolean('privacy.discordPresence'))
      timer ??= setTimeout(report, DELAY);
  };
  cursorMoved.on(changed);
  monaco.editor.onDidChangeModelLanguage(changed);
  useTabs.subscribe(changed);
  useWorkspace.subscribe(changed);
  useProblems.subscribe(changed);
  useSettings.subscribe(changed);
  window.addEventListener('focus', changed);
  changed();
}

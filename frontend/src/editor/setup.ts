/** One-time Monaco configuration. */
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import CssWorker from 'monaco-editor/language/css/css.worker?worker';
import HtmlWorker from 'monaco-editor/language/html/html.worker?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker?worker';
import TsWorker from 'monaco-editor/language/typescript/ts.worker?worker';

self.MonacoEnvironment = {
  getWorker(_workerId: string, label: string) {
    if (label === 'json') return new JsonWorker();
    if (label === 'css' || label === 'scss' || label === 'less') return new CssWorker();
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new HtmlWorker();
    if (label === 'typescript' || label === 'javascript') return new TsWorker();
    return new EditorWorker();
  },
};

export function setupMonaco(): void {
  monaco.languages.register({ id: 'toml', extensions: ['.toml'], aliases: ['TOML'] });
  monaco.languages.setLanguageConfiguration('toml', {
    comments: { lineComment: '#' },
    brackets: [
      ['[', ']'],
      ['{', '}'],
    ],
    autoClosingPairs: [
      { open: '[', close: ']' },
      { open: '{', close: '}' },
      { open: '"', close: '"' },
      { open: "'", close: "'" },
    ],
  });
  // Our grammar colors JSON; the JSON service must not replace the tokens.
  monaco.json.jsonDefaults.setModeConfiguration({
    ...monaco.json.jsonDefaults.modeConfiguration,
    tokens: false,
  });
  monaco.json.jsonDefaults.setDiagnosticsOptions({
    validate: true,
    allowComments: true,
    trailingCommas: 'ignore',
  });
  for (const defaults of [
    monaco.typescript.typescriptDefaults,
    monaco.typescript.javascriptDefaults,
  ]) {
    defaults.setCompilerOptions({
      target: monaco.typescript.ScriptTarget.ESNext,
      moduleResolution: monaco.typescript.ModuleResolutionKind.NodeJs,
      jsx: monaco.typescript.JsxEmit.ReactJSX,
      allowNonTsExtensions: true,
      allowJs: true,
    });
    // Without the project's files, type errors would mostly be false. Keep syntax errors.
    defaults.setDiagnosticsOptions({ noSemanticValidation: true, noSuggestionDiagnostics: true });
  }
}

/** Turns Monaco's built in TypeScript features off while a language server provides them. */
export function setBuiltinTypeScript(enabled: boolean): void {
  for (const defaults of [
    monaco.typescript.typescriptDefaults,
    monaco.typescript.javascriptDefaults,
  ]) {
    defaults.setModeConfiguration({
      completionItems: enabled,
      hovers: enabled,
      documentSymbols: enabled,
      definitions: enabled,
      references: enabled,
      documentHighlights: enabled,
      rename: enabled,
      diagnostics: enabled,
      documentRangeFormattingEdits: enabled,
      signatureHelp: enabled,
      onTypeFormattingEdits: enabled,
      codeActions: enabled,
      inlayHints: enabled,
    });
  }
}

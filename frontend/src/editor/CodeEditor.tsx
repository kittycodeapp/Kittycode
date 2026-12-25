import * as monaco from 'monaco-editor';
import { useEffect, useRef } from 'react';
import { setting, useSettings } from '../settings/store';
import { getDocument, writeDocument } from './documents';
import { applyReveal, cursorMoved, registerEditor, type CodeEditorInstance } from './instances';
import { useTabs, type Tab } from './tabs';
import { uriPath } from '../lib/paths';

const viewStates = new Map<string, monaco.editor.ICodeEditorViewState>();

export function editorOptions(): monaco.editor.IEditorOptions & monaco.editor.IGlobalEditorOptions {
  const animations = setting.boolean('workbench.animations');
  return {
    fontFamily: setting.string('editor.fontFamily'),
    fontSize: setting.number('editor.fontSize'),
    fontLigatures: setting.boolean('editor.fontLigatures'),
    wordWrap: setting.string('editor.wordWrap') as 'on' | 'off',
    minimap: { enabled: setting.boolean('editor.minimap') },
    lineNumbers: setting.string('editor.lineNumbers') as monaco.editor.LineNumbersType,
    renderWhitespace: setting.string('editor.renderWhitespace') as 'none',
    bracketPairColorization: { enabled: setting.boolean('editor.bracketPairColorization') },
    autoClosingBrackets: setting.boolean('editor.autoClosingBrackets')
      ? 'languageDefined'
      : 'never',
    stickyScroll: { enabled: setting.boolean('editor.stickyScroll') },
    cursorSmoothCaretAnimation: animations && setting.boolean('editor.smoothCaret') ? 'on' : 'off',
    smoothScrolling: animations,
  };
}

const sharedOptions: monaco.editor.IStandaloneEditorConstructionOptions = {
  automaticLayout: true,
  // Places the cursor by the text as drawn, not by counting columns: see `lib/fonts.ts`.
  disableMonospaceOptimizations: true,
  fixedOverflowWidgets: true,
  glyphMargin: true,
  lineDecorationsWidth: 8,
  padding: { top: 10, bottom: 10 },
  scrollBeyondLastLine: true,
  mouseWheelZoom: false,
  renderLineHighlight: 'all',
  cursorBlinking: 'smooth',
  scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
  overviewRulerBorder: false,
  'semanticHighlighting.enabled': false,
};

export function CodeEditor({ groupId, tab }: { groupId: string; tab: Tab }) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<CodeEditorInstance | null>(null);
  const settings = useSettings((state) => state.values);

  useEffect(() => {
    const instance = monaco.editor.create(host.current!, {
      ...sharedOptions,
      ...editorOptions(),
      model: null,
    });
    editor.current = instance;
    const unregister = registerEditor(groupId, instance);
    const focus = instance.onDidFocusEditorWidget(() => useTabs.setState({ activeGroup: groupId }));
    const cursor = instance.onDidChangeCursorPosition(() => cursorMoved.emit(instance));
    const blur = instance.onDidBlurEditorText(() => {
      const model = instance.getModel();
      if (setting.string('files.autoSave') !== 'onFocusChange' || !model) return;
      const doc = model.uri.scheme === 'file' ? getDocument(uriPath(model.uri)) : undefined;
      if (doc && doc.model.getAlternativeVersionId() !== doc.savedVersion)
        void writeDocument(doc).catch((error: unknown) => console.warn(error));
    });
    return () => {
      focus.dispose();
      cursor.dispose();
      blur.dispose();
      unregister();
      instance.dispose();
      editor.current = null;
    };
  }, [groupId]);

  useEffect(() => {
    editor.current?.updateOptions(editorOptions());
  }, [settings]);

  useEffect(() => {
    const instance = editor.current;
    const doc = tab.docKey ? getDocument(tab.docKey) : undefined;
    if (!instance || !doc) return;
    const viewKey = `${groupId}:${doc.key}`;
    instance.setModel(doc.model);
    instance.updateOptions({ readOnly: doc.readonly });
    const state = viewStates.get(viewKey);
    if (state) instance.restoreViewState(state);
    if (useTabs.getState().activeGroup === groupId) instance.focus();
    applyReveal(instance);
    cursorMoved.emit(instance);
    return () => {
      const saved = instance.saveViewState();
      if (saved) viewStates.set(viewKey, saved);
    };
  }, [groupId, tab.docKey]);

  return <div className="monaco-host" ref={host} />;
}

import * as monaco from 'monaco-editor';
import { useEffect, useRef } from 'react';
import { useSettings } from '../settings/store';
import { editorOptions } from './CodeEditor';
import { getDocument } from './documents';
import { ensureHighlighting } from './highlighter';
import type { Tab } from './tabs';

export function DiffEditor({ tab }: { tab: Tab }) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  const settings = useSettings((state) => state.values);
  const diff = tab.diff!;

  useEffect(() => {
    let disposed = false;
    const owned: monaco.editor.ITextModel[] = [];
    void ensureHighlighting(diff.language).then(() => {
      if (disposed) return;
      const model = (text: string) => {
        const created = monaco.editor.createModel(text, diff.language);
        owned.push(created);
        return created;
      };
      const right = diff.modifiedKey ? getDocument(diff.modifiedKey)?.model : undefined;
      const instance = monaco.editor.createDiffEditor(host.current!, {
        ...editorOptions(),
        automaticLayout: true,
        disableMonospaceOptimizations: true,
        fixedOverflowWidgets: true,
        readOnly: !right,
        originalEditable: false,
        renderSideBySide: true,
        scrollBeyondLastLine: false,
      });
      instance.setModel({
        original: model(diff.original),
        modified: right ?? model(diff.modified ?? ''),
      });
      editor.current = instance;
    });
    return () => {
      disposed = true;
      editor.current?.dispose();
      editor.current = null;
      for (const model of owned) model.dispose();
    };
  }, [diff]);

  useEffect(() => {
    editor.current?.updateOptions(editorOptions());
  }, [settings]);

  return <div className="monaco-host" ref={host} />;
}

/** Conversions between the protocol's types and Monaco's. LSP counts from 0, Monaco from 1. */
import * as monaco from 'monaco-editor';
import type {
  CompletionItem,
  Diagnostic,
  DocumentSymbol,
  Location,
  LocationLink,
  MarkupContent,
  MarkedString,
  Position,
  Range,
  SymbolInformation,
  TextEdit,
} from 'vscode-languageserver-protocol';

export const toPosition = (position: monaco.IPosition): Position => ({
  line: position.lineNumber - 1,
  character: position.column - 1,
});

export const toRange = (range: monaco.IRange): Range => ({
  start: { line: range.startLineNumber - 1, character: range.startColumn - 1 },
  end: { line: range.endLineNumber - 1, character: range.endColumn - 1 },
});

export const fromRange = (range: Range): monaco.IRange => ({
  startLineNumber: range.start.line + 1,
  startColumn: range.start.character + 1,
  endLineNumber: range.end.line + 1,
  endColumn: range.end.character + 1,
});

/** Servers encode URIs differently; Monaco's form is the one used as a key. */
export const normalizeUri = (uri: string): string => monaco.Uri.parse(uri).toString();

export const fromTextEdit = (edit: TextEdit): monaco.languages.TextEdit => ({
  range: fromRange(edit.range),
  text: edit.newText,
});

export function markdown(
  content: MarkupContent | MarkedString | MarkedString[] | string | undefined,
): monaco.IMarkdownString[] {
  if (!content) return [];
  if (Array.isArray(content)) return content.flatMap(markdown);
  if (typeof content === 'string') return [{ value: content }];
  if ('kind' in content)
    return [{ value: content.kind === 'markdown' ? content.value : escape(content.value) }];
  return [{ value: `\`\`\`${content.language}\n${content.value}\n\`\`\`` }];
}

const escape = (text: string) => text.replace(/[\\`*_{}[\]()#+\-.!<>]/g, '\\$&');

const SEVERITY = [
  monaco.MarkerSeverity.Error,
  monaco.MarkerSeverity.Warning,
  monaco.MarkerSeverity.Info,
  monaco.MarkerSeverity.Hint,
];

export function toMarker(diagnostic: Diagnostic, source: string): monaco.editor.IMarkerData {
  return {
    ...fromRange(diagnostic.range),
    severity: SEVERITY[(diagnostic.severity ?? 1) - 1]!,
    // Protocol 3.18 also allows markup here.
    message: typeof diagnostic.message === 'string' ? diagnostic.message : diagnostic.message.value,
    source: diagnostic.source ?? source,
    code: diagnostic.code === undefined ? undefined : String(diagnostic.code),
    tags: diagnostic.tags?.map((tag) =>
      tag === 1 ? monaco.MarkerTag.Unnecessary : monaco.MarkerTag.Deprecated,
    ),
  };
}

const K = monaco.languages.CompletionItemKind;
/** Indexed by the protocol's CompletionItemKind, which starts at 1. */
const COMPLETION_KINDS = [
  K.Text,
  K.Method,
  K.Function,
  K.Constructor,
  K.Field,
  K.Variable,
  K.Class,
  K.Interface,
  K.Module,
  K.Property,
  K.Unit,
  K.Value,
  K.Enum,
  K.Keyword,
  K.Snippet,
  K.Color,
  K.File,
  K.Reference,
  K.Folder,
  K.EnumMember,
  K.Constant,
  K.Struct,
  K.Event,
  K.Operator,
  K.TypeParameter,
];

export function toCompletion(
  item: CompletionItem,
  word: monaco.IRange,
): monaco.languages.CompletionItem {
  const edit = item.textEdit;
  const range = !edit
    ? word
    : 'range' in edit
      ? fromRange(edit.range)
      : { insert: fromRange(edit.insert), replace: fromRange(edit.replace) };
  const documentation = markdown(item.documentation)[0];
  return {
    label: item.labelDetails
      ? {
          label: item.label,
          detail: item.labelDetails.detail,
          description: item.labelDetails.description,
        }
      : item.label,
    kind: COMPLETION_KINDS[(item.kind ?? 1) - 1] ?? K.Text,
    detail: item.detail,
    documentation,
    sortText: item.sortText,
    filterText: item.filterText,
    preselect: item.preselect,
    insertText: edit?.newText ?? item.insertText ?? item.label,
    insertTextRules:
      item.insertTextFormat === 2
        ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet
        : undefined,
    additionalTextEdits: item.additionalTextEdits?.map(fromTextEdit),
    commitCharacters: item.commitCharacters,
    tags:
      item.deprecated || item.tags?.includes(1)
        ? [monaco.languages.CompletionItemTag.Deprecated]
        : [],
    range,
  };
}

export function toLocations(
  result: Location | Location[] | LocationLink[] | null | undefined,
): monaco.languages.LocationLink[] {
  const list = result ? (Array.isArray(result) ? result : [result]) : [];
  return list.map((item) =>
    'targetUri' in item
      ? {
          uri: monaco.Uri.parse(item.targetUri),
          range: fromRange(item.targetRange),
          targetSelectionRange: fromRange(item.targetSelectionRange),
          originSelectionRange: item.originSelectionRange && fromRange(item.originSelectionRange),
        }
      : { uri: monaco.Uri.parse(item.uri), range: fromRange(item.range) },
  );
}

export function toSymbols(
  result: (DocumentSymbol | SymbolInformation)[] | null,
): monaco.languages.DocumentSymbol[] {
  return (result ?? []).map((symbol) => {
    const range = fromRange('location' in symbol ? symbol.location.range : symbol.range);
    return {
      name: symbol.name,
      detail: 'detail' in symbol ? (symbol.detail ?? '') : '',
      kind: (symbol.kind - 1) as monaco.languages.SymbolKind,
      tags: [],
      containerName: 'containerName' in symbol ? symbol.containerName : undefined,
      range,
      selectionRange: 'selectionRange' in symbol ? fromRange(symbol.selectionRange) : range,
      children: 'children' in symbol ? toSymbols(symbol.children ?? []) : undefined,
    };
  });
}

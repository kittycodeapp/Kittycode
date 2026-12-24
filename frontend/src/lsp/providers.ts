/** Monaco language features backed by one language server. */
import * as monaco from 'monaco-editor';
import type {
  CodeAction,
  Command,
  CompletionItem,
  CompletionList,
  Diagnostic,
  DocumentHighlight,
  FoldingRange,
  Hover,
  InlayHint,
  Location,
  LocationLink,
  SignatureHelp,
  TextEdit,
  WorkspaceEdit,
} from 'vscode-languageserver-protocol';
import { ensurePreviewModels } from '../editor/preview-models';
import { applyWorkspaceEdit } from '../editor/workspace-edit';
import { reportError } from '../state/ui';
import type { LanguageClient } from './client';
import {
  fromRange,
  fromTextEdit,
  markdown,
  toCompletion,
  toLocations,
  toPosition,
  toRange,
  toSymbols,
} from './convert';

export interface Server {
  id: string;
  client: LanguageClient;
  /** Sends edits that are still waiting, so that answers match what is on screen. */
  flush: (model: monaco.editor.ITextModel) => void;
  diagnostics: (model: monaco.editor.ITextModel) => Diagnostic[];
  serves: (model: monaco.editor.ITextModel) => boolean;
}

const servers = new Map<string, Server>();
const COMMAND = 'purrsmith.lsp.run';

/** Runs a code action or command that a server offered. */
async function runAction(server: Server, action: CodeAction | Command): Promise<void> {
  let item = action as CodeAction;
  const isCommand = typeof (action as Command).command === 'string';
  if (!isCommand) {
    if (!item.edit && server.client.capabilities.codeActionProvider)
      item = await server.client.request<CodeAction>('codeAction/resolve', item).catch(() => item);
    if (item.edit) await applyWorkspaceEdit(item.edit);
  }
  const command = isCommand ? (action as Command) : item.command;
  if (command)
    await server.client.request('workspace/executeCommand', {
      command: command.command,
      arguments: command.arguments,
    });
}

monaco.editor.registerCommand(COMMAND, (_accessor, id: string, action: CodeAction | Command) => {
  const server = servers.get(id);
  if (server) runAction(server, action).catch(reportError);
});

export function registerProviders(server: Server, languages: string[]): () => void {
  servers.set(server.id, server);
  const { client } = server;
  const caps = client.capabilities;
  const l = monaco.languages;
  const disposables: monaco.IDisposable[] = [];

  /** Calls the server, or returns null when the model is not handled by it. */
  const ask = async <R>(
    method: string,
    model: monaco.editor.ITextModel,
    params: object,
    token?: monaco.CancellationToken,
  ): Promise<R | null> => {
    if (!server.serves(model)) return null;
    server.flush(model);
    try {
      return await client.request<R>(
        method,
        { textDocument: { uri: model.uri.toString() }, ...params },
        token,
      );
    } catch (error) {
      if (!token?.isCancellationRequested) console.warn(method, error);
      return null;
    }
  };
  const at = (position: monaco.Position) => ({ position: toPosition(position) });

  for (const language of languages) {
    const completion = caps.completionProvider;
    if (completion) {
      const originals = new WeakMap<monaco.languages.CompletionItem, CompletionItem>();
      disposables.push(
        l.registerCompletionItemProvider(language, {
          triggerCharacters: completion.triggerCharacters,
          async provideCompletionItems(model, position, context, token) {
            const result = await ask<CompletionItem[] | CompletionList>(
              'textDocument/completion',
              model,
              {
                ...at(position),
                context: {
                  triggerKind: context.triggerKind + 1,
                  triggerCharacter: context.triggerCharacter,
                },
              },
              token,
            );
            if (!result) return { suggestions: [] };
            const items = Array.isArray(result) ? result : result.items;
            const word = model.getWordUntilPosition(position);
            const range = new monaco.Range(
              position.lineNumber,
              word.startColumn,
              position.lineNumber,
              position.column,
            );
            return {
              incomplete: !Array.isArray(result) && result.isIncomplete,
              suggestions: items.map((item) => {
                const suggestion = toCompletion(item, range);
                originals.set(suggestion, item);
                return suggestion;
              }),
            };
          },
          resolveCompletionItem: completion.resolveProvider
            ? async (suggestion, token) => {
                const original = originals.get(suggestion);
                if (!original) return suggestion;
                const resolved = await client
                  .request<CompletionItem>('completionItem/resolve', original, token)
                  .catch(() => original);
                return {
                  ...suggestion,
                  detail: resolved.detail ?? suggestion.detail,
                  documentation: markdown(resolved.documentation)[0] ?? suggestion.documentation,
                  additionalTextEdits:
                    resolved.additionalTextEdits?.map(fromTextEdit) ??
                    suggestion.additionalTextEdits,
                };
              }
            : undefined,
        }),
      );
    }

    if (caps.hoverProvider)
      disposables.push(
        l.registerHoverProvider(language, {
          async provideHover(model, position, token) {
            const hover = await ask<Hover>('textDocument/hover', model, at(position), token);
            return hover
              ? {
                  contents: markdown(hover.contents),
                  range: hover.range && fromRange(hover.range),
                }
              : null;
          },
        }),
      );

    if (caps.signatureHelpProvider)
      disposables.push(
        l.registerSignatureHelpProvider(language, {
          signatureHelpTriggerCharacters: caps.signatureHelpProvider.triggerCharacters,
          signatureHelpRetriggerCharacters: caps.signatureHelpProvider.retriggerCharacters,
          async provideSignatureHelp(model, position, token) {
            const help = await ask<SignatureHelp>(
              'textDocument/signatureHelp',
              model,
              at(position),
              token,
            );
            if (!help) return null;
            return {
              value: {
                activeSignature: help.activeSignature ?? 0,
                activeParameter: help.activeParameter ?? 0,
                signatures: help.signatures.map((s) => ({
                  label: s.label,
                  documentation: markdown(s.documentation)[0],
                  parameters: (s.parameters ?? []).map((p) => ({
                    label: p.label,
                    documentation: markdown(p.documentation)[0],
                  })),
                  activeParameter: s.activeParameter ?? undefined,
                })),
              },
              dispose() {},
            };
          },
        }),
      );

    const locate = async (
      method: string,
      model: monaco.editor.ITextModel,
      position: monaco.Position,
      token: monaco.CancellationToken,
      extra: object = {},
    ) => {
      const result = await ask<Location | Location[] | LocationLink[]>(
        method,
        model,
        { ...at(position), ...extra },
        token,
      );
      const locations = toLocations(result);
      await ensurePreviewModels(locations.map((location) => location.uri));
      return locations;
    };
    if (caps.definitionProvider)
      disposables.push(
        l.registerDefinitionProvider(language, {
          provideDefinition: (m, p, t) => locate('textDocument/definition', m, p, t),
        }),
      );
    if (caps.typeDefinitionProvider)
      disposables.push(
        l.registerTypeDefinitionProvider(language, {
          provideTypeDefinition: (m, p, t) => locate('textDocument/typeDefinition', m, p, t),
        }),
      );
    if (caps.implementationProvider)
      disposables.push(
        l.registerImplementationProvider(language, {
          provideImplementation: (m, p, t) => locate('textDocument/implementation', m, p, t),
        }),
      );
    if (caps.referencesProvider)
      disposables.push(
        l.registerReferenceProvider(language, {
          provideReferences: (m, p, context, t) =>
            locate('textDocument/references', m, p, t, {
              context: { includeDeclaration: context.includeDeclaration },
            }),
        }),
      );

    if (caps.documentHighlightProvider)
      disposables.push(
        l.registerDocumentHighlightProvider(language, {
          async provideDocumentHighlights(model, position, token) {
            const result = await ask<DocumentHighlight[]>(
              'textDocument/documentHighlight',
              model,
              at(position),
              token,
            );
            return (result ?? []).map((h) => ({
              range: fromRange(h.range),
              kind: (h.kind ?? 1) - 1,
            }));
          },
        }),
      );

    if (caps.documentSymbolProvider)
      disposables.push(
        l.registerDocumentSymbolProvider(language, {
          async provideDocumentSymbols(model, token) {
            return toSymbols(await ask('textDocument/documentSymbol', model, {}, token));
          },
        }),
      );

    const options = (model: monaco.editor.ITextModel) => {
      const { tabSize, insertSpaces } = model.getOptions();
      return { tabSize, insertSpaces };
    };
    if (caps.documentFormattingProvider)
      disposables.push(
        l.registerDocumentFormattingEditProvider(language, {
          displayName: server.id,
          async provideDocumentFormattingEdits(model, _options, token) {
            const edits = await ask<TextEdit[]>(
              'textDocument/formatting',
              model,
              { options: options(model) },
              token,
            );
            return (edits ?? []).map(fromTextEdit);
          },
        }),
      );
    if (caps.documentRangeFormattingProvider)
      disposables.push(
        l.registerDocumentRangeFormattingEditProvider(language, {
          async provideDocumentRangeFormattingEdits(model, range, _options, token) {
            const edits = await ask<TextEdit[]>(
              'textDocument/rangeFormatting',
              model,
              { range: toRange(range), options: options(model) },
              token,
            );
            return (edits ?? []).map(fromTextEdit);
          },
        }),
      );

    if (caps.renameProvider)
      disposables.push(
        l.registerRenameProvider(language, {
          async provideRenameEdits(model, position, newName) {
            if (!server.serves(model)) return { edits: [] };
            server.flush(model);
            try {
              const edit = await client.request<WorkspaceEdit | null>('textDocument/rename', {
                textDocument: { uri: model.uri.toString() },
                ...at(position),
                newName,
              });
              // Applied here: Monaco on its own cannot edit files that are not open.
              if (edit) await applyWorkspaceEdit(edit);
              return { edits: [] };
            } catch (error) {
              return { edits: [], rejectReason: String((error as Error).message) };
            }
          },
          async resolveRenameLocation(model, position) {
            const word = model.getWordAtPosition(position);
            const fallback = {
              range: new monaco.Range(
                position.lineNumber,
                word?.startColumn ?? position.column,
                position.lineNumber,
                word?.endColumn ?? position.column,
              ),
              text: word?.word ?? '',
            };
            const provider = caps.renameProvider;
            if (typeof provider !== 'object' || !provider.prepareProvider || !server.serves(model))
              return fallback;
            server.flush(model);
            try {
              const result = await client.request<
                Parameters<typeof fromRange>[0] | { range: Parameters<typeof fromRange>[0] } | null
              >('textDocument/prepareRename', {
                textDocument: { uri: model.uri.toString() },
                ...at(position),
              });
              if (!result) return { ...fallback, rejectReason: 'This cannot be renamed.' };
              const range =
                'start' in result ? result : 'range' in result ? result.range : undefined;
              if (!range) return fallback;
              const found = fromRange(range);
              return { range: found, text: model.getValueInRange(found) };
            } catch (error) {
              return { ...fallback, rejectReason: String((error as Error).message) };
            }
          },
        }),
      );

    if (caps.codeActionProvider)
      disposables.push(
        l.registerCodeActionProvider(language, {
          async provideCodeActions(model, range, context, token) {
            const wanted = toRange(range);
            const diagnostics = server
              .diagnostics(model)
              .filter(
                (d) =>
                  d.range.start.line <= wanted.end.line && d.range.end.line >= wanted.start.line,
              );
            const result = await ask<(Command | CodeAction)[]>(
              'textDocument/codeAction',
              model,
              {
                range: wanted,
                context: { diagnostics, only: context.only ? [context.only] : undefined },
              },
              token,
            );
            return {
              actions: (result ?? []).map((action) => ({
                title: action.title,
                kind: 'kind' in action ? action.kind : 'quickfix',
                isPreferred: 'isPreferred' in action ? action.isPreferred : false,
                disabled: 'disabled' in action ? action.disabled?.reason : undefined,
                command: { id: COMMAND, title: action.title, arguments: [server.id, action] },
              })),
              dispose() {},
            };
          },
        }),
      );

    if (caps.foldingRangeProvider)
      disposables.push(
        l.registerFoldingRangeProvider(language, {
          async provideFoldingRanges(model, _context, token) {
            const ranges = await ask<FoldingRange[]>('textDocument/foldingRange', model, {}, token);
            return ranges?.map((r) => ({
              start: r.startLine + 1,
              end: r.endLine + 1,
              kind: r.kind ? new l.FoldingRangeKind(r.kind) : undefined,
            }));
          },
        }),
      );

    if (caps.inlayHintProvider)
      disposables.push(
        l.registerInlayHintsProvider(language, {
          async provideInlayHints(model, range, token) {
            const hints = await ask<InlayHint[]>(
              'textDocument/inlayHint',
              model,
              { range: toRange(range) },
              token,
            );
            return {
              hints: (hints ?? []).map((hint) => ({
                position: {
                  lineNumber: hint.position.line + 1,
                  column: hint.position.character + 1,
                },
                label:
                  typeof hint.label === 'string'
                    ? hint.label
                    : hint.label.map((part) => part.value).join(''),
                kind: hint.kind,
                paddingLeft: hint.paddingLeft,
                paddingRight: hint.paddingRight,
              })),
              dispose() {},
            };
          },
        }),
      );
  }

  return () => {
    servers.delete(server.id);
    for (const disposable of disposables) disposable.dispose();
  };
}

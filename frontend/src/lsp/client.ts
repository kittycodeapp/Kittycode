/**
 * The protocol side of a language server connection: handshake, document synchronisation and
 * the requests a server sends to the editor. It knows nothing about Monaco or Tauri.
 */
import type {
  ApplyWorkspaceEditParams,
  ConfigurationParams,
  Diagnostic,
  InitializeParams,
  InitializeResult,
  PublishDiagnosticsParams,
  RegistrationParams,
  ServerCapabilities,
  TextDocumentContentChangeEvent,
  UnregistrationParams,
  WorkspaceEdit,
} from 'vscode-languageserver-protocol';
import { CONTENT_MODIFIED, Peer, RpcError, type Cancellation } from './rpc';
import type { Transport } from '../transport/transport';

export interface Folder {
  uri: string;
  name: string;
}

export interface ClientHandlers {
  diagnostics?: (uri: string, diagnostics: Diagnostic[]) => void;
  applyEdit?: (edit: WorkspaceEdit) => Promise<boolean>;
  log?: (text: string) => void;
  /** Important messages meant for the user. */
  message?: (severity: 'error' | 'warning' | 'info', text: string) => void;
  /** What the server is busy with, or `null` when it is idle. */
  progress?: (text: string | null) => void;
  /** Answers `workspace/configuration` for one section. */
  configuration?: (section: string | undefined) => unknown;
}

export interface ClientOptions {
  folders: Folder[];
  handlers?: ClientHandlers;
  initializationOptions?: unknown;
}

const SYMBOL_KINDS = Array.from({ length: 26 }, (_, i) => i + 1);

function capabilities(): InitializeParams['capabilities'] {
  const dynamic = { dynamicRegistration: false };
  const linked = { dynamicRegistration: false, linkSupport: true };
  const markup = ['markdown', 'plaintext'] as ('markdown' | 'plaintext')[];
  return {
    general: { positionEncodings: ['utf-16'] },
    window: { workDoneProgress: true, showMessage: {} },
    workspace: {
      applyEdit: true,
      workspaceEdit: {
        documentChanges: true,
        resourceOperations: ['create', 'rename', 'delete'],
      },
      configuration: true,
      workspaceFolders: true,
      didChangeConfiguration: dynamic,
      didChangeWatchedFiles: { dynamicRegistration: true },
      executeCommand: dynamic,
    },
    textDocument: {
      synchronization: { didSave: true },
      completion: {
        contextSupport: true,
        completionItem: {
          snippetSupport: true,
          documentationFormat: markup,
          deprecatedSupport: true,
          preselectSupport: true,
          tagSupport: { valueSet: [1] },
          insertReplaceSupport: true,
          labelDetailsSupport: true,
          resolveSupport: { properties: ['documentation', 'detail', 'additionalTextEdits'] },
        },
      },
      hover: { contentFormat: markup },
      signatureHelp: {
        signatureInformation: {
          documentationFormat: markup,
          parameterInformation: { labelOffsetSupport: true },
          activeParameterSupport: true,
        },
        contextSupport: true,
      },
      definition: linked,
      typeDefinition: linked,
      implementation: linked,
      references: dynamic,
      documentHighlight: dynamic,
      documentSymbol: {
        hierarchicalDocumentSymbolSupport: true,
        symbolKind: { valueSet: SYMBOL_KINDS as never },
      },
      codeAction: {
        codeActionLiteralSupport: {
          codeActionKind: {
            valueSet: ['', 'quickfix', 'refactor', 'source', 'source.organizeImports'],
          },
        },
        isPreferredSupport: true,
        disabledSupport: true,
        dataSupport: true,
        resolveSupport: { properties: ['edit'] },
      },
      formatting: dynamic,
      rangeFormatting: dynamic,
      rename: { prepareSupport: true },
      foldingRange: { lineFoldingOnly: true },
      inlayHint: dynamic,
      publishDiagnostics: {
        relatedInformation: true,
        versionSupport: true,
        tagSupport: { valueSet: [1, 2] },
        codeDescriptionSupport: true,
        dataSupport: true,
      },
    },
  };
}

export class LanguageClient {
  readonly peer: Peer;
  capabilities: ServerCapabilities = {};
  private tokens = new Map<string | number, string>();
  /** Ids under which the server asked to be told about file changes. */
  private watchers = new Set<string>();

  constructor(
    private readonly transport: Transport,
    private readonly options: ClientOptions,
  ) {
    this.peer = new Peer(transport);
    this.listen(options.handlers ?? {});
  }

  get wantsFileEvents(): boolean {
    return this.watchers.size > 0;
  }

  async start(): Promise<void> {
    const [first] = this.options.folders;
    const params: InitializeParams = {
      processId: null,
      clientInfo: { name: 'Purrsmith' },
      rootUri: first?.uri ?? null,
      workspaceFolders: this.options.folders,
      capabilities: capabilities(),
      initializationOptions: this.options.initializationOptions,
    };
    const result = await this.peer.request<InitializeResult>('initialize', params);
    this.capabilities = result.capabilities;
    this.peer.notify('initialized', {});
    this.peer.notify('workspace/didChangeConfiguration', { settings: {} });
  }

  private listen(handlers: ClientHandlers): void {
    const peer = this.peer;
    peer.onNotification('textDocument/publishDiagnostics', (p: PublishDiagnosticsParams) =>
      handlers.diagnostics?.(p.uri, p.diagnostics),
    );
    peer.onNotification('window/logMessage', (p: { message: string }) => handlers.log?.(p.message));
    peer.onNotification('window/showMessage', (p: { type: number; message: string }) => {
      if (p.type <= 2) handlers.message?.(p.type === 1 ? 'error' : 'warning', p.message);
      else handlers.log?.(p.message);
    });
    peer.onNotification(
      '$/progress',
      (p: {
        token: string | number;
        value: { kind: string; title?: string; message?: string; percentage?: number };
      }) => {
        const { kind, title, message, percentage } = p.value;
        if (kind === 'begin') this.tokens.set(p.token, title ?? '');
        else if (kind === 'end') this.tokens.delete(p.token);
        const name = this.tokens.get(p.token);
        if (name === undefined) {
          handlers.progress?.([...this.tokens.values()].at(-1) ?? null);
          return;
        }
        const detail = message ? ` ${message}` : '';
        const percent = percentage === undefined ? '' : ` ${Math.round(percentage)}%`;
        handlers.progress?.(`${name}${detail}${percent}`);
      },
    );
    peer.onRequest('window/workDoneProgress/create', () => null);
    peer.onRequest('window/showMessageRequest', (p: { message: string }) => {
      handlers.message?.('info', p.message);
      return null;
    });
    peer.onRequest('workspace/workspaceFolders', () => this.options.folders);
    peer.onRequest('workspace/configuration', (p: ConfigurationParams) =>
      p.items.map((item) => handlers.configuration?.(item.section) ?? null),
    );
    peer.onRequest('workspace/applyEdit', async (p: ApplyWorkspaceEditParams) => ({
      applied: (await handlers.applyEdit?.(p.edit)) ?? false,
    }));
    peer.onRequest('client/registerCapability', (p: RegistrationParams) => {
      for (const r of p.registrations)
        if (r.method === 'workspace/didChangeWatchedFiles') this.watchers.add(r.id);
      return null;
    });
    peer.onRequest('client/unregisterCapability', (p: UnregistrationParams) => {
      for (const r of p.unregisterations) this.watchers.delete(r.id);
      return null;
    });
    for (const method of [
      'workspace/semanticTokens/refresh',
      'workspace/inlayHint/refresh',
      'workspace/diagnostic/refresh',
      'workspace/codeLens/refresh',
    ])
      peer.onRequest(method, () => null);
  }

  didOpen(uri: string, languageId: string, version: number, text: string): void {
    this.peer.notify('textDocument/didOpen', {
      textDocument: { uri, languageId, version, text },
    });
  }

  /** Sends edits in the form the server asked for. */
  didChange(
    uri: string,
    version: number,
    changes: TextDocumentContentChangeEvent[],
    fullText: () => string,
  ): void {
    const sync = this.capabilities.textDocumentSync;
    const kind = typeof sync === 'number' ? sync : (sync?.change ?? 0);
    if (kind === 0) return;
    this.peer.notify('textDocument/didChange', {
      textDocument: { uri, version },
      contentChanges: kind === 2 ? changes : [{ text: fullText() }],
    });
  }

  didSave(uri: string, text: () => string): void {
    const sync = this.capabilities.textDocumentSync;
    const save = typeof sync === 'object' ? sync.save : undefined;
    const includeText = typeof save === 'object' && save.includeText;
    this.peer.notify('textDocument/didSave', {
      textDocument: { uri },
      ...(includeText ? { text: text() } : {}),
    });
  }

  didClose(uri: string): void {
    this.peer.notify('textDocument/didClose', { textDocument: { uri } });
  }

  filesChanged(changes: { uri: string; type: 1 | 2 | 3 }[]): void {
    if (this.wantsFileEvents && changes.length)
      this.peer.notify('workspace/didChangeWatchedFiles', { changes });
  }

  /**
   * Sends a request. rust-analyzer answers "content modified" while it is still loading a
   * project, in which case the request is worth repeating.
   */
  async request<R>(method: string, params: unknown, cancel?: Cancellation): Promise<R> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.peer.request<R>(method, params, cancel);
      } catch (error) {
        const retry = error instanceof RpcError && error.code === CONTENT_MODIFIED;
        if (!retry || attempt === 5 || cancel?.isCancellationRequested) throw error;
        await new Promise((resolve) => setTimeout(resolve, 300 * attempt));
      }
    }
  }

  /** Asks the server to exit, but never waits for a hung one. */
  async stop(): Promise<void> {
    const timeout = new Promise((resolve) => setTimeout(resolve, 2000));
    try {
      await Promise.race([this.peer.request('shutdown', null), timeout]);
      this.peer.notify('exit', null);
    } catch {
      // The server is already gone.
    }
    this.peer.dispose('the language server was stopped');
    this.transport.close();
  }
}

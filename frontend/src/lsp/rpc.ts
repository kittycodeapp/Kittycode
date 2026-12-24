/** JSON-RPC 2.0 as used by the Language Server Protocol. */
import type { Transport } from '../transport/transport';

export class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

export const METHOD_NOT_FOUND = -32601;
export const REQUEST_CANCELLED = -32800;
export const CONTENT_MODIFIED = -32801;

export interface Cancellation {
  isCancellationRequested: boolean;
  onCancellationRequested(listener: () => void): unknown;
}

interface Message {
  id?: number | string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
}

type RequestHandler = (params: never) => unknown;
type NotificationHandler = (params: never) => void;

export class Peer {
  private nextId = 0;
  private pending = new Map<
    number | string,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  private requests = new Map<string, RequestHandler>();
  private notifications = new Map<string, NotificationHandler>();
  private closed: string | null = null;
  /** Called for every message, for the protocol log. */
  trace?: (direction: 'send' | 'receive', message: string) => void;

  constructor(private readonly transport: Transport) {
    transport.onMessage((text) => this.receive(text));
    transport.onClose((reason) => this.dispose(reason));
  }

  request<R>(method: string, params: unknown, cancel?: Cancellation): Promise<R> {
    if (this.closed) return Promise.reject(new Error(this.closed));
    if (cancel?.isCancellationRequested)
      return Promise.reject(new RpcError(REQUEST_CANCELLED, 'cancelled'));
    const id = ++this.nextId;
    return new Promise<R>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      cancel?.onCancellationRequested(() => {
        if (!this.pending.delete(id)) return;
        this.send({ method: '$/cancelRequest', params: { id } });
        reject(new RpcError(REQUEST_CANCELLED, 'cancelled'));
      });
      this.send({ id, method, params });
    });
  }

  notify(method: string, params: unknown): void {
    if (!this.closed) this.send({ method, params });
  }

  onRequest(method: string, handler: RequestHandler): void {
    this.requests.set(method, handler);
  }

  onNotification(method: string, handler: NotificationHandler): void {
    this.notifications.set(method, handler);
  }

  dispose(reason = 'the connection was closed'): void {
    if (this.closed) return;
    this.closed = reason;
    for (const { reject } of this.pending.values()) reject(new Error(reason));
    this.pending.clear();
  }

  private send(message: Message): void {
    const text = JSON.stringify({ jsonrpc: '2.0', ...message });
    this.trace?.('send', text);
    this.transport.send(text);
  }

  private receive(text: string): void {
    this.trace?.('receive', text);
    let message: Message;
    try {
      message = JSON.parse(text) as Message;
    } catch {
      console.warn('ignoring a message that is not JSON');
      return;
    }
    if (message.method === undefined) {
      const waiting = message.id === undefined ? undefined : this.pending.get(message.id);
      if (!waiting) return;
      this.pending.delete(message.id!);
      if (message.error)
        waiting.reject(new RpcError(message.error.code, message.error.message));
      else waiting.resolve(message.result);
    } else if (message.id === undefined) {
      this.notifications.get(message.method)?.(message.params as never);
    } else {
      void this.answer(message.id, message.method, message.params);
    }
  }

  private async answer(id: number | string, method: string, params: unknown) {
    const handler = this.requests.get(method);
    if (!handler) {
      this.send({ id, error: { code: METHOD_NOT_FOUND, message: `unsupported: ${method}` } });
      return;
    }
    try {
      const result = await handler(params as never);
      this.send({ id, result: result ?? null });
    } catch (error) {
      this.send({ id, error: { code: -32603, message: String(error) } });
    }
  }
}

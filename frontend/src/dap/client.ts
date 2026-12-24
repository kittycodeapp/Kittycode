/** The Debug Adapter Protocol: requests, responses and events over a framed channel. */
import type { Transport } from '../transport/transport';

interface Message {
  seq: number;
  type: 'request' | 'response' | 'event';
  command?: string;
  event?: string;
  arguments?: unknown;
  body?: unknown;
  request_seq?: number;
  success?: boolean;
  message?: string;
}

export class DapError extends Error {}

export class DapClient {
  private seq = 0;
  private pending = new Map<
    number,
    { resolve: (body: unknown) => void; reject: (error: Error) => void; command: string }
  >();
  private listeners = new Map<string, ((body: never) => void)[]>();
  private closed: string | null = null;
  /** Called for every message, for the protocol log. */
  trace?: (direction: 'send' | 'receive', message: string) => void;

  constructor(private readonly transport: Transport) {
    transport.onMessage((text) => this.receive(text));
    transport.onClose((reason) => this.dispose(reason));
  }

  on<T = Record<string, unknown>>(event: string, listener: (body: T) => void): void {
    const list = this.listeners.get(event) ?? [];
    list.push(listener as (body: never) => void);
    this.listeners.set(event, list);
  }

  request<T = Record<string, unknown>>(command: string, args?: unknown): Promise<T> {
    if (this.closed) return Promise.reject(new DapError(this.closed));
    const seq = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(seq, {
        resolve: resolve as (body: unknown) => void,
        reject,
        command,
      });
      this.send({ seq, type: 'request', command, arguments: args });
    });
  }

  dispose(reason = 'the debug adapter was closed'): void {
    if (this.closed) return;
    this.closed = reason;
    for (const { reject } of this.pending.values()) reject(new DapError(reason));
    this.pending.clear();
    this.emit('$closed', reason);
  }

  close(): void {
    this.dispose();
    this.transport.close();
  }

  private send(message: Message): void {
    const text = JSON.stringify(message);
    this.trace?.('send', text);
    this.transport.send(text);
  }

  private emit(event: string, body: unknown): void {
    for (const listener of this.listeners.get(event) ?? []) listener(body as never);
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
    if (message.type === 'response') {
      const waiting = this.pending.get(message.request_seq!);
      if (!waiting) return;
      this.pending.delete(message.request_seq!);
      if (message.success) waiting.resolve(message.body ?? {});
      else waiting.reject(new DapError(errorText(message, waiting.command)));
    } else if (message.type === 'event') {
      this.emit(message.event!, message.body ?? {});
    } else if (message.type === 'request') {
      // No reverse requests are announced, so none are supported.
      this.send({
        seq: ++this.seq,
        type: 'response',
        request_seq: message.seq,
        command: message.command,
        success: false,
        message: 'notSupported',
      });
    }
  }
}

function errorText(message: Message, command: string): string {
  const detail = (message.body as { error?: { format?: string; variables?: object } })?.error;
  if (detail?.format) {
    const variables = (detail.variables ?? {}) as Record<string, string>;
    return detail.format.replace(/\{(\w+)\}/g, (whole, name: string) => variables[name] ?? whole);
  }
  return message.message || `the debug adapter rejected "${command}"`;
}

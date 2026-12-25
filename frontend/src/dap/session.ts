/**
 * One debugging session: the startup handshake, breakpoints, execution control and inspection.
 * It knows nothing about the user interface.
 */
import type { Transport } from '../transport/transport';
import { adapterFor, launchArguments, type AdapterId, type LaunchConfig } from './adapters';
import { DapClient } from './client';
import type {
  BreakpointSpec,
  BreakpointState,
  Capabilities,
  OutputEvent,
  Scope,
  StackFrame,
  Thread,
  Variable,
} from './types';
import { fromNative, toNative } from '../lib/paths';

export interface SessionEvents {
  stopped?: (info: {
    threadId: number;
    reason: string;
    description?: string;
    text?: string;
  }) => void;
  continued?: () => void;
  output?: (event: OutputEvent) => void;
  /** An adapter changed its mind about a breakpoint, e.g. after loading a library. */
  breakpointChanged?: (path: string, states: Map<number, BreakpointState>) => void;
  ended?: (exitCode: number | null) => void;
}

export interface SessionOptions {
  config: LaunchConfig;
  cwd: string;
  stopOnEntry: boolean;
  /** Which exception filters to switch on, given the ones the adapter offers. */
  exceptionFilters: (capabilities: Capabilities) => string[];
  /** Breakpoints by absolute file path. */
  breakpoints: () => Map<string, BreakpointSpec[]>;
  events: SessionEvents;
}

const START_TIMEOUT = 60_000;
const LAST_OUTPUT_DELAY = 300;

export class DebugSession {
  readonly client: DapClient;
  readonly adapter: AdapterId;
  capabilities: Capabilities = {};
  /** The thread that execution commands act on. */
  threadId: number | null = null;
  private exitCode: number | null = null;
  private over = false;
  private leaving = false;
  private initialized = false;
  /** Adapter ids of breakpoints, to match later change events. */
  private placed = new Map<number, { path: string; line: number }>();
  /** Resolves when the connection to the adapter is gone. */
  private readonly gone: Promise<void>;
  private states = new Map<string, Map<number, BreakpointState>>();

  constructor(
    transport: Transport,
    private readonly options: SessionOptions,
  ) {
    const adapter = adapterFor(options.config.type);
    if (!adapter) throw new Error(`unknown debugger type "${options.config.type}"`);
    this.adapter = adapter;
    this.client = new DapClient(transport);
    this.gone = new Promise((resolve) => this.client.on('$closed', () => resolve()));
    this.listen();
  }

  private listen(): void {
    const { events } = this.options;
    const client = this.client;
    client.on<{ threadId?: number; reason: string; description?: string; text?: string }>(
      'stopped',
      (body) => {
        void this.stopped(body);
      },
    );
    client.on('continued', () => events.continued?.());
    client.on<OutputEvent>('output', (body) => {
      // What an adapter prints before answering `initialize` is its own start banner.
      // After we asked it to leave, the output is not the program's: lldb-dap 18 crashes on
      // its way out and sends the whole report.
      if (body.category !== 'telemetry' && this.initialized && !this.leaving) events.output?.(body);
    });
    client.on<{ exitCode: number }>('exited', (body) => {
      this.exitCode = body.exitCode;
    });
    client.on('terminated', () => this.end());
    client.on('$closed', () => this.end());
    client.on<{ breakpoint: BreakpointState }>('breakpoint', ({ breakpoint }) => {
      const where = breakpoint.id === undefined ? undefined : this.placed.get(breakpoint.id);
      const states = where && this.states.get(where.path);
      if (!where || !states) return;
      states.set(where.line, { ...states.get(where.line), ...breakpoint });
      events.breakpointChanged?.(where.path, states);
    });
  }

  private async stopped(body: {
    threadId?: number;
    reason: string;
    description?: string;
    text?: string;
  }): Promise<void> {
    let { threadId } = body;
    // An adapter may stop "all threads" without naming one.
    if (threadId === undefined) threadId = (await this.threads())[0]?.id;
    if (threadId === undefined || this.over) return;
    this.threadId = threadId;
    this.options.events.stopped?.({ ...body, threadId });
  }

  private end(): void {
    if (this.over) return;
    this.over = true;
    this.options.events.ended?.(this.exitCode);
    // The program's last output may still be on its way: gdb forwards it from a thread of its
    // own and drops it when told to quit. So the adapter is asked to leave a moment later, and
    // killed if it does not.
    setTimeout(() => {
      void this.disconnect().catch(() => {});
      void this.left(this.attached ? 2000 : 500).then(() => this.client.close());
    }, LAST_OUTPUT_DELAY);
  }

  /**
   * Initializes, launches and configures. The adapter answers `launch` only after being
   * configured, and announces that it is ready for that with the `initialized` event.
   */
  async start(): Promise<void> {
    const client = this.client;
    const ready = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('the debug adapter did not become ready')),
        START_TIMEOUT,
      );
      const done = (error?: Error) => {
        clearTimeout(timer);
        if (error) reject(error);
        else resolve();
      };
      client.on('initialized', () => done());
      client.on<string>('$closed', (reason) => done(new Error(reason)));
    });
    // A failure before `initialized` is reported through `launch`.
    ready.catch(() => {});

    this.capabilities = await client.request<Capabilities>('initialize', {
      clientID: 'kittycode',
      clientName: 'KittyCode',
      adapterID: this.adapter,
      locale: 'en',
      linesStartAt1: true,
      columnsStartAt1: true,
      pathFormat: 'path',
      supportsVariableType: true,
      supportsVariablePaging: false,
      supportsRunInTerminalRequest: false,
      supportsProgressReporting: false,
    });
    this.initialized = true;

    const { config, cwd, stopOnEntry } = this.options;
    const launch = () =>
      client.request(config.request, launchArguments(this.adapter, config, { cwd, stopOnEntry }));
    // debugpy and lldb-dap say they are ready only after `launch`. gdb is ready at once and
    // starts the program on `launch`, so it has to be configured first.
    const launchFirst = this.adapter !== 'gdb';
    let launched = launchFirst ? launch() : null;
    const failed = launched?.then(() => new Promise<never>(() => {}));
    await Promise.race(failed ? [ready, failed] : [ready]);

    for (const [path, breakpoints] of this.options.breakpoints())
      await this.setBreakpoints(path, breakpoints);
    const filters = this.capabilities.exceptionBreakpointFilters;
    if (filters?.length)
      await client.request('setExceptionBreakpoints', {
        filters: this.options.exceptionFilters(this.capabilities),
      });
    launched ??= launch();
    if (this.capabilities.supportsConfigurationDoneRequest)
      await Promise.all([launched, client.request('configurationDone')]);
    else await launched;
  }

  /** Sends all breakpoints of one file and returns their states by requested line. */
  async setBreakpoints(
    path: string,
    breakpoints: BreakpointSpec[],
  ): Promise<Map<number, BreakpointState>> {
    const caps = this.capabilities;
    const states = new Map<number, BreakpointState>();
    const sent: BreakpointSpec[] = [];
    for (const b of breakpoints) {
      if (!b.enabled) continue;
      const unsupported =
        (b.logMessage && !caps.supportsLogPoints && 'logpoints') ||
        (b.condition && !caps.supportsConditionalBreakpoints && 'conditions') ||
        (b.hitCondition && !caps.supportsHitConditionalBreakpoints && 'hit counts');
      // Sending it anyway would turn it into a breakpoint that always stops.
      if (unsupported)
        states.set(b.line, {
          verified: false,
          message: `This debugger does not support ${unsupported}.`,
        });
      else sent.push(b);
    }
    const result = await this.client.request<{ breakpoints: BreakpointState[] }>('setBreakpoints', {
      source: { path: toNative(path), name: path.slice(path.lastIndexOf('/') + 1) },
      breakpoints: sent.map(({ line, condition, hitCondition, logMessage }) => ({
        line,
        condition,
        hitCondition,
        logMessage,
      })),
      sourceModified: false,
    });
    for (const [id, where] of this.placed) if (where.path === path) this.placed.delete(id);
    sent.forEach((b, i) => {
      const state = result.breakpoints[i] ?? { verified: false };
      states.set(b.line, state);
      if (state.id !== undefined) this.placed.set(state.id, { path, line: b.line });
    });
    this.states.set(path, states);
    return states;
  }

  setExceptionFilters(filters: string[]): Promise<unknown> {
    return this.client.request('setExceptionBreakpoints', { filters });
  }

  async threads(): Promise<Thread[]> {
    const result = await this.client.request<{ threads: Thread[] }>('threads');
    return result.threads;
  }

  async stackTrace(threadId: number): Promise<StackFrame[]> {
    const result = await this.client.request<{ stackFrames: StackFrame[] }>('stackTrace', {
      threadId,
      startFrame: 0,
      levels: 200,
    });
    return result.stackFrames.map((frame) =>
      frame.source?.path
        ? { ...frame, source: { ...frame.source, path: fromNative(frame.source.path) } }
        : frame,
    );
  }

  async scopes(frameId: number): Promise<Scope[]> {
    return (await this.client.request<{ scopes: Scope[] }>('scopes', { frameId })).scopes;
  }

  async variables(variablesReference: number): Promise<Variable[]> {
    const result = await this.client.request<{ variables: Variable[] }>('variables', {
      variablesReference,
    });
    return result.variables;
  }

  async evaluate(
    expression: string,
    frameId: number | undefined,
    context: 'watch' | 'repl' | 'hover',
  ): Promise<Variable> {
    const result = await this.client.request<{
      result: string;
      type?: string;
      variablesReference: number;
    }>('evaluate', { expression, frameId, context });
    return {
      name: expression,
      value: result.result,
      type: result.type,
      variablesReference: result.variablesReference,
    };
  }

  private async step(command: string): Promise<void> {
    if (this.threadId === null) return;
    this.options.events.continued?.();
    await this.client.request(command, { threadId: this.threadId });
  }

  continue = () => this.step('continue');
  stepOver = () => this.step('next');
  stepInto = () => this.step('stepIn');
  stepOut = () => this.step('stepOut');

  async pause(): Promise<void> {
    const threadId = this.threadId ?? (await this.threads())[0]?.id;
    if (threadId !== undefined) await this.client.request('pause', { threadId });
  }

  private get attached(): boolean {
    return this.options.config.request !== 'launch';
  }

  /** A program that was started is ended; one that was attached to keeps running. */
  private disconnect() {
    this.leaving = true;
    return this.client.request('disconnect', { terminateDebuggee: !this.attached });
  }

  /** Waits for the adapter to exit by itself, but not for longer than `patience`. */
  private left(patience: number): Promise<void> {
    return Promise.race([this.gone, new Promise<void>((resolve) => setTimeout(resolve, patience))]);
  }

  /** Ends the session and the adapter. */
  async stop(): Promise<void> {
    const timeout = new Promise((resolve) => setTimeout(resolve, 2000));
    const goodbye = this.disconnect().catch(() => {});
    await Promise.race([goodbye, timeout]);
    // An adapter answers before it has let go of an attached program. Killed at that point, it
    // takes the program down with it on Windows.
    if (this.attached) await this.left(2000);
    this.end();
    this.client.close();
  }
}

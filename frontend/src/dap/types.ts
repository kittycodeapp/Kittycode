/** The parts of the Debug Adapter Protocol that the IDE uses. */

export interface Capabilities {
  supportsConfigurationDoneRequest?: boolean;
  supportsConditionalBreakpoints?: boolean;
  supportsHitConditionalBreakpoints?: boolean;
  supportsLogPoints?: boolean;
  supportsTerminateRequest?: boolean;
  supportsEvaluateForHovers?: boolean;
  supportsSetVariable?: boolean;
  exceptionBreakpointFilters?: ExceptionFilter[];
}

export interface ExceptionFilter {
  filter: string;
  label: string;
  default?: boolean;
}

export interface BreakpointSpec {
  /** 1 based. */
  line: number;
  enabled: boolean;
  condition?: string;
  hitCondition?: string;
  logMessage?: string;
}

export interface BreakpointState {
  /** The adapter could place the breakpoint. */
  verified: boolean;
  /** Where it ended up, which can differ from the requested line. */
  line?: number;
  message?: string;
  id?: number;
}

export interface Source {
  name?: string;
  path?: string;
  sourceReference?: number;
}

export interface Thread {
  id: number;
  name: string;
}

export interface StackFrame {
  id: number;
  name: string;
  line: number;
  column: number;
  source?: Source;
  presentationHint?: 'normal' | 'label' | 'subtle';
}

export interface Scope {
  name: string;
  variablesReference: number;
  expensive: boolean;
  presentationHint?: string;
}

export interface Variable {
  name: string;
  value: string;
  type?: string;
  variablesReference: number;
  evaluateName?: string;
}

export interface OutputEvent {
  category?: string;
  output: string;
  source?: Source;
  line?: number;
}

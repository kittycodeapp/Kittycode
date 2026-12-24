/** Commands reject with `{ kind, message }`; everything else is stringified. */
export function errorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'message' in error) return String(error.message);
  return String(error);
}

export function errorKind(error: unknown): string | undefined {
  if (error && typeof error === 'object' && 'kind' in error) return String(error.kind);
  return undefined;
}

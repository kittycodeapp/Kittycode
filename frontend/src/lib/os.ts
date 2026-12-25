/** The operating system the backend runs on. Set once at start, before any path is read. */
export type Os = 'macos' | 'linux' | 'windows';

let current: Os = 'linux';

export const os = (): Os => current;

export function setOs(value: Os): void {
  current = value;
}

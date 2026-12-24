/** Small helpers for the project's own configuration files. */
import { api } from '../ipc';
import { dirname } from './paths';

export async function readIfPresent(path: string): Promise<string | null> {
  return (await api.stamp(path)) ? (await api.readFile(path)).content : null;
}

/** Creates a file with the given contents, and its folder, unless it is already there. */
export async function createFromTemplate(path: string, contents: string): Promise<void> {
  if (await api.stamp(path)) return;
  const folder = dirname(path);
  if (!(await api.stamp(folder))) await api.createDir(folder);
  await api.createFile(path);
  await api.writeFile(path, contents, false, null, false);
}

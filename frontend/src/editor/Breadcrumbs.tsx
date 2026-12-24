import { ChevronRight } from 'lucide-react';
import { api } from '../ipc';
import { dirname, join, relativeTo, rootOf } from '../lib/paths';
import { quickPick, reportError } from '../state/ui';
import { useWorkspace } from '../state/workspace';
import { openFile } from './actions';

/** Offers the entries of a folder, descending until a file is picked. */
async function browse(directory: string): Promise<void> {
  const entries = await api.listDir(directory);
  const id = await quickPick(
    directory,
    entries.map((e) => ({ id: e.path, label: e.kind === 'dir' ? `${e.name}/` : e.name })),
  );
  const entry = entries.find((e) => e.path === id);
  if (entry?.kind === 'dir') await browse(entry.path);
  else if (entry) await openFile(entry.path);
}

export function Breadcrumbs({ path }: { path: string }) {
  const roots = useWorkspace((state) => state.roots);
  const root = rootOf(path, roots);
  const parts = relativeTo(path, roots).split('/').filter(Boolean);
  let directory = root ? (roots.length > 1 ? dirname(root) : root) : '';
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumbs">
      {parts.map((part, index) => {
        const parent = directory || '/';
        directory = join(directory, part);
        return (
          <span key={index} className="crumb">
            {index > 0 && <ChevronRight size={12} />}
            <button onClick={() => void browse(parent).catch(reportError)}>{part}</button>
          </span>
        );
      })}
    </nav>
  );
}

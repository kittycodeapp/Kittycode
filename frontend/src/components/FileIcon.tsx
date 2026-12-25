/** The icon of a file: letters, the language's logo, or that logo in the theme's color. */
import { Database, File, FileLock2, FileText, Image, SquareTerminal } from 'lucide-react';
import { useSetting } from '../settings/store';
import { fileKind } from './fileKinds';

const SYMBOLS = {
  image: Image,
  lock: FileLock2,
  database: Database,
  text: FileText,
  terminal: SquareTerminal,
};

/** `look` overrides the chosen icons, for the previews in the settings. */
export function FileIcon({ path, look }: { path: string; look?: string }) {
  const chosen = useSetting<string>('workbench.fileIcons');
  const style = look ?? chosen;
  const kind = fileKind(path);
  if (style === 'letters')
    return (
      <span
        className="file-icon"
        style={{ color: kind?.color ?? 'var(--color-text-muted)' }}
        aria-hidden="true"
      >
        {kind?.label ?? '≡'}
      </span>
    );
  const Symbol = kind?.symbol ? SYMBOLS[kind.symbol] : File;
  const color =
    style === 'mono' ? 'var(--color-accent)' : (kind?.color ?? 'var(--color-text-muted)');
  return (
    <span
      className={`file-icon${style === 'mono' ? ' tinted' : ''}`}
      style={{ color }}
      aria-hidden="true"
    >
      {kind?.logo ? (
        <svg className="logo" viewBox="0 0 24 24" width="14" height="14">
          <path d={kind.logo} fill="currentColor" />
        </svg>
      ) : (
        <Symbol size={14} />
      )}
    </span>
  );
}

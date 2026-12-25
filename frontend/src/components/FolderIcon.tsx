/** The icon of a folder, in the style chosen in the settings. All shapes are our own. */
import { useSetting } from '../settings/store';

const CLOSED =
  'M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18Z';
// The back of an open folder, then its front flap.
const BACK =
  'M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h7.5A1.5 1.5 0 0 1 20 9v1H7a2 2 0 0 0-1.9 1.4L3 17.5Z';
const FRONT =
  'M7 11.5h14.5a.8.8 0 0 1 .77 1.03l-1.9 6.2a1.5 1.5 0 0 1-1.44 1.07H4.3a.8.8 0 0 1-.77-1.03l2-6.2A1.5 1.5 0 0 1 7 11.5Z';
// A folder that is a cat's head: two ears, two eyes.
const CAT =
  'M4.5 20.5A1.5 1.5 0 0 1 3 19V4.3c0-.8.9-1.2 1.5-.7L9 7.5h6l4.5-3.9c.6-.5 1.5-.1 1.5.7V19a1.5 1.5 0 0 1-1.5 1.5Z';
const CAT_BACK = 'M3 10V4.3c0-.8.9-1.2 1.5-.7L9 7.5h6l4.5-3.9c.6-.5 1.5-.1 1.5.7V10Z';

/** Colors by what a folder usually holds. */
const PURPOSES: [names: RegExp, color: string][] = [
  [/^(src|source|lib|app|crates|packages)$/, '#4c93e6'],
  [/^(tests?|specs?|__tests__|e2e)$/, '#4fae6d'],
  [/^(docs?|documentation)$/, '#d9a21f'],
  [/^(assets|public|static|images|img|icons|fonts|media)$/, '#a97ad0'],
  [/^(scripts|tools|bin|config)$/, '#2ea8bf'],
  [/^(\.git|\.github|\.vscode|\.idea)$/, '#e0703f'],
  [/^(node_modules|target|dist|build|out|vendor|\.next|\.cache)$/, 'var(--color-text-muted)'],
];

export const folderColor = (name: string) =>
  PURPOSES.find(([names]) => names.test(name.toLowerCase()))?.[1] ?? 'var(--color-accent)';

/** `look` overrides the chosen icons, for the previews in the settings. */
export function FolderIcon({ name, open, look }: { name: string; open: boolean; look?: string }) {
  const chosen = useSetting<string>('workbench.folderIcons');
  const style = look ?? chosen;
  if (style === 'none') return null;
  const color =
    style === 'outline'
      ? 'var(--color-text-muted)'
      : style === 'colored'
        ? folderColor(name)
        : 'var(--color-accent)';
  return (
    <span
      className={`file-icon folder-icon${color === 'var(--color-accent)' ? ' tinted' : ''}`}
      style={{ color }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" width="15" height="15">
        {style === 'outline' ? (
          <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
            {open ? (
              <>
                <path d={BACK} />
                <path d={FRONT} />
              </>
            ) : (
              <path d={CLOSED} />
            )}
          </g>
        ) : style === 'cat' ? (
          open ? (
            <>
              <path d={CAT_BACK} fill="currentColor" opacity="0.55" />
              <path d={FRONT} fill="currentColor" />
            </>
          ) : (
            <>
              <path d={CAT} fill="currentColor" />
              <g fill="var(--color-bg)">
                <circle cx="8.6" cy="13.2" r="1.5" />
                <circle cx="15.4" cy="13.2" r="1.5" />
                <path d="M10.8 16.2h2.4L12 17.6Z" />
              </g>
            </>
          )
        ) : open ? (
          <>
            <path d={BACK} fill="currentColor" opacity="0.55" />
            <path d={FRONT} fill="currentColor" />
          </>
        ) : (
          <path d={CLOSED} fill="currentColor" />
        )}
      </svg>
    </span>
  );
}

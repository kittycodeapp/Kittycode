import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  Ellipsis,
  FileSymlink,
  Minus,
  Plus,
  RefreshCw,
  Undo2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { executeCommand } from '../commands/registry';
import { FileIcon } from '../components/FileIcon';
import { IconButton } from '../components/IconButton';
import { Select } from '../components/Select';
import { openFile } from '../editor/actions';
import { api, type GitCommit, type GitEntry } from '../ipc';
import { basename, dirname } from '../lib/paths';
import { showMenu } from '../state/ui';
import { useWorkspace } from '../state/workspace';
import * as actions from './actions';
import { absolutePath, decoration, refreshGit, selectRepository, useGit } from './store';

export function GitActions() {
  const status = useGit((s) => s.status);
  if (!status) return null;
  return (
    <>
      <IconButton icon={ArrowDownToLine} label="Pull" onClick={() => void actions.pull()} />
      <IconButton icon={ArrowUpFromLine} label="Push" onClick={() => void actions.push()} />
      <IconButton icon={RefreshCw} label="Refresh" onClick={() => void refreshGit()} />
      <IconButton
        icon={Ellipsis}
        label="More Git actions"
        onClick={(e) =>
          showMenu(e, [
            { label: 'Fetch', run: () => void actions.fetch() },
            { label: 'Switch Branch…', run: () => void executeCommand('git.checkout') },
            { label: 'Create Branch…', run: () => void executeCommand('git.createBranch') },
            { label: 'Merge Branch…', run: () => void executeCommand('git.merge') },
            {
              label: 'Abort Merge',
              disabled: !status.merging,
              run: () => void actions.abortMerge(),
            },
          ])
        }
      />
    </>
  );
}

function ChangeRow({ entry, staged }: { entry: GitEntry; staged: boolean }) {
  const mark = decoration(
    staged ? { ...entry, worktree: '.' } : { ...entry, index: entry.untracked ? '?' : entry.index },
  );
  const directory = dirname(`/${entry.path}`).slice(1);
  return (
    <li className={`change-row git-${mark.kind}`} data-path={entry.path}>
      <button
        className="change-name"
        title={entry.path}
        onClick={() => void actions.showChange(entry, staged)}
      >
        <FileIcon path={entry.path} />
        <span className="ellipsis">{basename(entry.path)}</span>
        {directory && <span className="muted ellipsis">{directory}</span>}
      </button>
      <span className="change-actions">
        {mark.kind !== 'deleted' && (
          <IconButton
            icon={FileSymlink}
            label="Open file"
            onClick={() => void openFile(absolutePath(entry))}
          />
        )}
        {staged ? (
          <IconButton
            icon={Minus}
            label="Unstage"
            onClick={() => void actions.unstage([entry.path])}
          />
        ) : (
          <>
            {!entry.conflicted && (
              <IconButton
                icon={Undo2}
                label="Discard changes"
                onClick={() => void actions.discard([entry])}
              />
            )}
            <IconButton
              icon={Plus}
              label="Stage"
              onClick={() => void actions.stage([entry.path])}
            />
          </>
        )}
      </span>
      <span className="git-letter">{mark.letter}</span>
    </li>
  );
}

function Section({
  title,
  entries,
  staged,
  children,
}: {
  title: string;
  entries: GitEntry[];
  staged: boolean;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(true);
  if (!entries.length) return null;
  return (
    <section aria-label={title}>
      <header className="section-header">
        <button onClick={() => setOpen(!open)} aria-expanded={open}>
          {title} <span className="muted">{entries.length}</span>
        </button>
        <span>{children}</span>
      </header>
      {open && (
        <ul>
          {entries.slice(0, 500).map((entry) => (
            <ChangeRow key={entry.path} entry={entry} staged={staged} />
          ))}
          {entries.length > 500 && <li className="muted">{entries.length - 500} more files…</li>}
        </ul>
      )}
    </section>
  );
}

function History() {
  const root = useGit((s) => s.root);
  const revision = useGit((s) => s.revision);
  const [open, setOpen] = useState(false);
  const [commits, setCommits] = useState<GitCommit[]>([]);
  useEffect(() => {
    if (!open || !root) return;
    let current = true;
    api.git
      .log(root, 100)
      .then((list) => current && setCommits(list))
      .catch(() => current && setCommits([]));
    return () => {
      current = false;
    };
  }, [open, root, revision]);
  return (
    <section aria-label="History">
      <header className="section-header">
        <button onClick={() => setOpen(!open)} aria-expanded={open}>
          History
        </button>
      </header>
      {open && (
        <ul>
          {commits.map((c) => (
            <li key={c.hash}>
              <button
                className="list-row"
                title={`${c.subject}\n${c.author} <${c.email}>\n${new Date(c.time * 1000).toLocaleString()}\n${c.hash}`}
                onClick={() => void actions.showCommit(c)}
              >
                <code className="muted">{c.shortHash}</code>
                <span className="ellipsis">{c.subject}</span>
                {c.refs && <span className="ref ellipsis">{c.refs}</span>}
              </button>
            </li>
          ))}
          {!commits.length && <li className="muted list-row">No commits yet.</li>}
        </ul>
      )}
    </section>
  );
}

/** With several folders open, source control works on one of them at a time. */
function RepositoryPicker() {
  const roots = useWorkspace((s) => s.roots);
  const root = useGit((s) => s.root);
  if (roots.length < 2) return null;
  return (
    <div className="repository-picker">
      <Select
        compact
        label="Repository"
        value={root ?? ''}
        options={roots.map((folder) => ({ value: folder, label: basename(folder) }))}
        onChange={(folder) => void selectRepository(folder)}
      />
    </div>
  );
}

export function GitView() {
  const { status, error, busy } = useGit();
  const hasFolder = useWorkspace((s) => s.roots.length > 0);
  const [message, setMessage] = useState('');
  const [amend, setAmend] = useState(false);

  useEffect(() => void refreshGit(), []);

  if (!hasFolder) return <p className="empty">Open a folder to use source control.</p>;
  if (error)
    return (
      <div className="git-view">
        <RepositoryPicker />
        <p className="empty error selectable">{error}</p>
      </div>
    );
  if (!status)
    return (
      <div className="git-view">
        <RepositoryPicker />
        <div className="empty">
          <p>This folder is not a Git repository.</p>
          <button className="button primary" onClick={() => void actions.init()}>
            Initialize Repository
          </button>
        </div>
      </div>
    );

  const conflicts = status.entries.filter((e) => e.conflicted);
  const staged = status.entries.filter((e) => !e.conflicted && !e.untracked && e.index !== '.');
  const changes = status.entries.filter(
    (e) => !e.conflicted && (e.untracked || e.worktree !== '.'),
  );
  const submit = async () => {
    if (await actions.commit(message, amend)) {
      setMessage('');
      setAmend(false);
    }
  };

  return (
    <div className="git-view">
      <RepositoryPicker />
      <div className="commit-box">
        <textarea
          className="field commit-message"
          rows={3}
          value={message}
          placeholder={`Message (${status.branch ?? 'detached HEAD'})`}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
            // Or the same Enter goes on to the question this opens, and answers it.
            e.preventDefault();
            void submit();
          }}
        />
        <div className="commit-actions">
          <label>
            <input type="checkbox" checked={amend} onChange={(e) => setAmend(e.target.checked)} />{' '}
            Amend
          </label>
          <button className="button primary" disabled={!!busy} onClick={() => void submit()}>
            <Check size={14} /> Commit
          </button>
        </div>
        {status.merging && (
          <div className="notice warning">
            <span>Merge in progress.</span>
            <button className="button small" onClick={() => void actions.abortMerge()}>
              Abort
            </button>
          </div>
        )}
      </div>
      <Section title="Merge Conflicts" entries={conflicts} staged={false} />
      <Section title="Staged Changes" entries={staged} staged>
        <IconButton
          icon={Minus}
          label="Unstage all"
          onClick={() => void actions.unstage(staged.map((e) => e.path))}
        />
      </Section>
      <Section title="Changes" entries={changes} staged={false}>
        <IconButton
          icon={Undo2}
          label="Discard all"
          onClick={() => void actions.discard(changes)}
        />
        <IconButton
          icon={Plus}
          label="Stage all"
          onClick={() => void actions.stage(changes.map((e) => e.path))}
        />
      </Section>
      {!status.entries.length && <p className="muted pad">No changes.</p>}
      <History />
    </div>
  );
}

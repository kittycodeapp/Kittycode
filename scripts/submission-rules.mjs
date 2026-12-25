/**
 * Where a submitted plugin comes from and who may publish it. Pure functions without Node or
 * browser APIs, so that the marketplace page says before sending what the workflow will say.
 */
import { belongs, checkPlugin, LIMITS } from './plugin-rules.mjs';

/** Names that only the project itself publishes under. */
const RESERVED_PUBLISHERS = ['kittycode', 'examples'];
export const ID = /^[a-z0-9][a-z0-9-]{0,63}\.[a-z0-9][a-z0-9-]{0,63}$/;
const LINK =
  /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?(?:\/tree\/([A-Za-z0-9._-]{1,100})(\/[A-Za-z0-9._/-]*)?)?\/?$/;

/** A link to a repository, or to a folder of one at a branch or tag. */
export function parseSource(link) {
  const url = String(link ?? '').trim();
  const parts = LINK.exec(url);
  const [, owner, repo, ref = '', path = ''] = parts ?? [];
  const folder = path.split('/').filter(Boolean);
  if (!parts || [repo, ref, ...folder].some((part) => part === '.' || part === '..'))
    throw new Error(
      'The repository must be a link like https://github.com/you/plugin, or ' +
        'https://github.com/you/plugins/tree/main/folder. A branch name with "/" is not ' +
        'supported; use a tag there.',
    );
  return { url, owner, repo, ref, path: folder.join('/') };
}

/**
 * The commit of a branch or tag of the repository itself. GitHub also serves the commits of
 * forks under a repository's address, so a commit id is not taken: anyone who forks could
 * publish their code under the owner's name.
 */
async function commitOf(base, name, kinds, api) {
  const ref = name.split('/').map(encodeURIComponent).join('/');
  for (const kind of kinds) {
    let found;
    try {
      found = await api(`${base}/git/ref/${kind}/${ref}`);
    } catch (error) {
      if (error.status === 404) continue;
      throw error;
    }
    let { object } = found;
    if (object.type === 'tag') ({ object } = await api(`${base}/git/tags/${object.sha}`));
    if (object.type === 'commit') return object.sha;
  }
  throw new Error(`The repository has no branch or tag "${name}". A commit id is not taken.`);
}

/**
 * The plugin's files as texts, from one commit, and who owns them. `api` asks GitHub for JSON
 * and throws errors that carry the HTTP `status`; `read` gives the bytes of one file.
 */
export async function fetchPlugin({ owner, repo, ref, path }, api, read) {
  const repository = await api(`repos/${owner}/${repo}`);
  if (repository.private) throw new Error('The repository has to be public.');
  // A renamed repository answers under its old address too, so the names are GitHub's.
  const name = repository.full_name;
  const base = `repos/${name}`;
  const commit = ref
    ? await commitOf(base, ref, ['heads', 'tags'], api)
    : await commitOf(base, repository.default_branch, ['heads'], api);
  const { tree: top } = await api(`${base}/git/commits/${commit}`);
  const { tree, truncated } = await api(`${base}/git/trees/${top.sha}?recursive=1`);
  if (truncated) throw new Error('The repository is too large. Give the plugin one of its own.');

  const prefix = path && `${path}/`;
  const taken = [];
  const skipped = [];
  for (const entry of tree) {
    if (entry.type === 'tree' || !entry.path.startsWith(prefix)) continue;
    const file = entry.path.slice(prefix.length);
    if (!belongs(file)) skipped.push(file);
    else if (entry.type !== 'blob' || entry.mode === '120000')
      throw new Error(`${file} is a link or a submodule; only plain files are taken.`);
    else taken.push({ file, path: entry.path, sha: entry.sha, size: entry.size });
  }
  if (!taken.length) throw new Error('There are no plugin files at that address.');
  const size = taken.reduce((sum, entry) => sum + entry.size, 0);
  if (taken.length > LIMITS.files || size > LIMITS.bytes)
    throw new Error(`The plugin is too large: at most ${LIMITS.files} files and 2 MB.`);

  const files = {};
  const decoder = new TextDecoder('utf-8', { fatal: true });
  for (const { file, path: full, sha } of taken) {
    const bytes = await read({ repository: name, commit, path: full, sha });
    try {
      files[file] = decoder.decode(bytes);
    } catch {
      throw new Error(`${file} is not UTF-8 text.`);
    }
  }
  return {
    owner: { login: repository.owner.login, id: repository.owner.id },
    url: `https://github.com/${name}/tree/${commit}${path && `/${path}`}`,
    commit,
    files,
    skipped,
  };
}

const triple = (version) => version.split('.').map(Number);
const newer = (a, b) => {
  const [x, y] = [triple(a), triple(b)];
  const at = x.findIndex((part, index) => part !== y[index]);
  return at >= 0 && x[at] > y[at];
};

/**
 * The structure rules, plus who may publish what. `owner` owns the repository the files come
 * from, `previous` is the manifest that is in the marketplace already, and `publishers` maps
 * each publisher name to its GitHub account id.
 */
export function judge(files, { login, id }, { previous, publishers }) {
  const { errors, warnings, manifest } = checkPlugin(files);
  if (manifest) {
    const { publisher, version } = manifest;
    if (RESERVED_PUBLISHERS.includes(publisher))
      errors.push(`The publisher "${publisher}" is reserved.`);
    else if (publisher !== login.toLowerCase())
      errors.push(
        `publisher must be the GitHub name of the repository's owner in lowercase: ` +
          `"${login.toLowerCase()}".`,
      );
    else if (Object.hasOwn(publishers, publisher) && publishers[publisher] !== id)
      errors.push(`The publisher name "${publisher}" belongs to another account.`);
    if (previous && !errors.length && !newer(version, previous.version))
      errors.push(`Version ${previous.version} is in the marketplace already; raise the version.`);
  }
  return { errors, warnings, manifest };
}

/**
 * What a plugin of the marketplace has to look like. Pure functions without Node or browser
 * APIs, so that the website, the submission check and the publishing run the same rules.
 * The app checks a download again, in `crates/extensions/src/market.rs`.
 */

export const LIMITS = {
  /** Of the packed plugin, which is a little larger than its files. */
  bytes: 2 * 1024 * 1024,
  files: 100,
  /** A longer line is minified code, which nobody can review. */
  line: 1000,
};

export const PERMISSIONS = {
  'workspace.read': 'Read files in the open folder',
  'workspace.write': 'Create and change files in the open folder, except Git and editor settings',
  'editor.read': 'Read the file you are editing and learn when files are saved',
  'editor.write': 'Change the text of files of the open folder in the editor',
  notifications: 'Show notifications',
};

const KEYS = [
  'publisher',
  'name',
  'version',
  'displayName',
  'description',
  'license',
  'engines',
  'main',
  'permissions',
  'contributes',
];
const EXTENSIONS = ['json', 'js', 'md', 'txt'];
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;
const IDENTIFIER = /^[a-z0-9][a-z0-9-]{0,63}$/;
const NUMBER = '(0|[1-9]\\d*)';
const VERSION = new RegExp(`^${NUMBER}\\.${NUMBER}\\.${NUMBER}$`);
const ENGINE = new RegExp(`^>=\\s*${NUMBER}\\.${NUMBER}\\.${NUMBER}$`);

/** A file path that means the same on every system. */
export function isPortable(path) {
  return path
    .split('/')
    .every(
      (part) =>
        /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(part) && !part.endsWith('.') && !RESERVED.test(part),
    );
}

/**
 * Whether a file of a repository or folder is part of the plugin. Hidden files, dependencies and
 * other kinds of files, such as screenshots, are left out.
 */
export const belongs = (path) =>
  !path.split('/').some((part) => part.startsWith('.') || part === 'node_modules') &&
  /(\.(js|json|md|txt)|(^|\/)LICENSE)$/.test(path);

const isText = (value) => typeof value === 'string' && value.trim() !== '';
/** `RegExp.test` alone would accept a list that holds one fitting text. */
const matches = (pattern, value) => typeof value === 'string' && pattern.test(value);
const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);

function parse(text, path, errors) {
  try {
    return JSON.parse(text);
  } catch (error) {
    errors.push(`${path} is not valid JSON: ${error.message}`);
    return undefined;
  }
}

function checkFiles(files, errors) {
  const paths = Object.keys(files);
  if (paths.length > LIMITS.files) errors.push(`More than ${LIMITS.files} files.`);
  const lower = new Set();
  for (const path of paths) {
    const extension = path.split('.').at(-1);
    if (!isPortable(path)) errors.push(`${path}: use only letters, digits, '.', '-' and '_'.`);
    else if (!EXTENSIONS.includes(extension) && !/(^|\/)LICENSE$/.test(path))
      errors.push(`${path}: only .js, .json, .md, .txt and LICENSE files are allowed.`);
    if (lower.has(path.toLowerCase())) errors.push(`${path} differs from another only in case.`);
    lower.add(path.toLowerCase());
    if (files[path].includes('\0')) errors.push(`${path} is not a text file.`);
    if (path.endsWith('.js') && files[path].split('\n').some((line) => line.length > LIMITS.line))
      errors.push(`${path}: lines over ${LIMITS.line} characters; submit readable source.`);
  }
  if (packed(files).length > LIMITS.bytes) errors.push('The plugin is larger than 2 MB.');
}

function checkContributes(manifest, files, errors) {
  const { contributes = {} } = manifest;
  if (!isObject(contributes)) return errors.push('contributes must be an object.');
  const prefix = `${manifest.publisher}.${manifest.name}.`;
  for (const key of Object.keys(contributes)) {
    const entries = contributes[key];
    if (!['commands', 'themes', 'configuration'].includes(key))
      errors.push(`contributes.${key} is not something KittyCode knows.`);
    else if (!Array.isArray(entries) || !entries.every(isObject))
      errors.push(`contributes.${key} must be a list of objects.`);
    else if (key === 'commands')
      for (const { command, title } of entries) {
        if (!isText(command) || !command.startsWith(prefix))
          errors.push(`Command ids must start with "${prefix}".`);
        if (!isText(title)) errors.push(`Command ${command} needs a title.`);
      }
    else if (key === 'themes')
      for (const { path } of entries) {
        if (typeof path !== 'string' || !Object.hasOwn(files, path))
          errors.push(`The theme file ${path} is missing.`);
        else parse(files[path], path, errors);
      }
    else
      for (const { key: setting, type, title } of entries) {
        if (!isText(setting) || !setting.startsWith(prefix))
          errors.push(`Setting keys must start with "${prefix}".`);
        if (!['boolean', 'number', 'string'].includes(type) || !isText(title))
          errors.push(`Setting ${setting} needs a title and a type: boolean, number or string.`);
      }
  }
}

/** The package as the app downloads it: the same bytes for the same files. */
export function packed(files) {
  const sorted = Object.fromEntries(
    Object.keys(files)
      .sort()
      .map((path) => [path, files[path]]),
  );
  return new TextEncoder().encode(JSON.stringify({ files: sorted }));
}

/**
 * Checks a plugin. `files` maps each path inside its folder to the file's text.
 * `errors` keep it out of the marketplace; `warnings` are for whoever reviews it.
 */
export function checkPlugin(files) {
  const errors = [];
  const warnings = [];
  checkFiles(files, errors);
  if (!Object.hasOwn(files, 'extension.json')) {
    errors.push('There is no extension.json.');
    return { errors, warnings, manifest: undefined };
  }
  const manifest = parse(files['extension.json'], 'extension.json', errors);
  if (!isObject(manifest)) {
    if (manifest !== undefined) errors.push('extension.json must be an object.');
    return { errors, warnings, manifest: undefined };
  }
  for (const key of Object.keys(manifest))
    if (!KEYS.includes(key)) errors.push(`extension.json has an unknown key: ${key}`);
  for (const key of ['publisher', 'name'])
    if (!matches(IDENTIFIER, manifest[key]))
      errors.push(`${key}: use up to 64 lowercase letters, digits and '-'.`);
  if (!matches(VERSION, manifest.version)) errors.push('version must look like 1.0.0.');
  for (const [key, length] of [
    ['displayName', 50],
    ['description', 200],
    ['license', 40],
  ])
    if (!isText(manifest[key]) || manifest[key].length > length)
      errors.push(`${key} is needed, with at most ${length} characters.`);
  if (!matches(ENGINE, manifest.engines?.kittycode))
    errors.push('engines.kittycode must look like ">=0.5.0".');

  const { main, permissions = [] } = manifest;
  if (main !== undefined && !(matches(/\.js$/, main) && Object.hasOwn(files, main)))
    errors.push('main must name a .js file of the plugin.');
  if (!Array.isArray(permissions) || new Set(permissions).size !== permissions.length)
    errors.push('permissions must be a list without repetitions.');
  else
    for (const permission of permissions)
      if (typeof permission !== 'string' || !Object.hasOwn(PERMISSIONS, permission))
        errors.push(`Unknown permission: ${permission}`);
  checkContributes(manifest, files, errors);

  if (Array.isArray(permissions) && permissions.includes('workspace.write'))
    warnings.push(
      'Asks to write files of the folder. That includes build scripts and other files that run.',
    );
  for (const [path, text] of Object.entries(files)) {
    if (!path.endsWith('.js')) continue;
    if (/\beval\s*\(|\bFunction\s*\(/.test(text)) warnings.push(`${path} builds code at run time.`);
    if (/\bimport\s*\(/.test(text)) warnings.push(`${path} uses import().`);
    if (/[A-Za-z0-9+/]{200,}/.test(text)) warnings.push(`${path} holds a long encoded string.`);
  }
  return { errors, warnings, manifest };
}

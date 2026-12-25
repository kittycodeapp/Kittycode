/**
 * Writes the manifest the application's updater reads, from the signed files of a release.
 *   node scripts/latest-json.mjs <folder with the downloads> <tag>
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { checkSignature } from './update-key.mjs';

const [folder, tag] = process.argv.slice(2);
const files = {
  'windows-x86_64': 'KittyCode-windows-x64-setup.exe',
  'darwin-aarch64': 'KittyCode-macos-arm64.app.tar.gz',
  'darwin-x86_64': 'KittyCode-macos-x64.app.tar.gz',
  'linux-x86_64': 'KittyCode-linux-x86_64.AppImage',
  'linux-x86_64-deb': 'KittyCode-linux-amd64.deb',
};

const platforms = {};
// A missing signature fails the release: that system would never hear of the new version.
for (const [target, file] of Object.entries(files)) {
  const signature = (await readFile(join(folder, `${file}.sig`), 'utf8')).trim();
  checkSignature(signature, file);
  platforms[target] = {
    signature,
    url: `https://github.com/kittycodeapp/Kittycode/releases/download/${tag}/${file}`,
  };
}

const version = tag.replace(/^v/, '');
// The application shows these points when it offers the update.
const releaseNotes = await readFile(
  new URL('../.github/release-notes.md', import.meta.url),
  'utf8',
);
const notes = releaseNotes
  .split(/^## /m)
  .find((section) => section.split(/\r?\n/)[0].trim() === `New in ${version}`);
if (!notes) throw new Error(`.github/release-notes.md has no "New in ${version}"`);
const manifest = {
  version,
  notes: notes.slice(notes.indexOf('\n')).trim(),
  pub_date: new Date().toISOString(),
  platforms,
};
await writeFile(join(folder, 'latest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

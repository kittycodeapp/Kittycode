#!/usr/bin/env node
/**
 * Checks and packs the marketplace's plugins.
 *
 *   node scripts/plugins.mjs check [folder...]     every folder under extensions/ by default
 *   node scripts/plugins.mjs build <out> [index]   packages and index.json; `index` is the
 *                                                  published index, whose packages never change
 */
import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPlugin, LIMITS, packed } from './plugin-rules.mjs';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../extensions');

/** The files of a plugin folder as texts, by their path inside it. Links are not followed. */
export async function readPlugin(folder) {
  const files = {};
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  async function walk(prefix) {
    for (const name of await readdir(join(folder, prefix))) {
      const path = prefix ? `${prefix}/${name}` : name;
      const info = await lstat(join(folder, path));
      if (info.isDirectory()) await walk(path);
      else if (!info.isFile()) throw new Error(`${path} is not a plain file.`);
      else {
        bytes += info.size;
        if (bytes > LIMITS.bytes || Object.keys(files).length >= LIMITS.files)
          throw new Error('The plugin is too large.');
        try {
          files[path] = decoder.decode(await readFile(join(folder, path)));
        } catch {
          throw new Error(`${path} is not UTF-8 text.`);
        }
      }
    }
  }
  await walk('');
  return files;
}

export async function check(folder) {
  try {
    const files = await readPlugin(folder);
    const result = checkPlugin(files);
    const { manifest } = result;
    const id = `${manifest?.publisher}.${manifest?.name}`;
    if (manifest && basename(resolve(folder)) !== id)
      result.errors.push(`The folder must be named ${id}.`);
    return { ...result, files };
  } catch (error) {
    return { errors: [error.message], warnings: [], files: {}, manifest: undefined };
  }
}

async function folders() {
  const entries = await readdir(root, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory()).map((entry) => join(root, entry.name));
}

/**
 * Writes a package per plugin and the index to `out`. A package that is in `published` under
 * the same version keeps its bytes, so changed files need a new version.
 */
export async function build(out, published = { extensions: [] }) {
  await mkdir(out, { recursive: true });
  const entries = [];
  const added = [];
  for (const folder of (await folders()).sort()) {
    const { errors, manifest, files } = await check(folder);
    if (errors.length) throw new Error(`${basename(folder)}: ${errors.join(' ')}`);
    const bytes = packed(files);
    const id = `${manifest.publisher}.${manifest.name}`;
    const file = `${id}-${manifest.version}.kcx.json`;
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const before = published.extensions.find((entry) => entry.id === id);
    if (before?.version === manifest.version && before.sha256 !== sha256)
      throw new Error(`${id}: its files changed, so it needs a version above ${before.version}.`);
    if (before?.sha256 !== sha256) {
      await writeFile(join(out, file), bytes);
      added.push(file);
    }
    entries.push({
      id,
      publisher: manifest.publisher,
      name: manifest.name,
      displayName: manifest.displayName,
      description: manifest.description,
      version: manifest.version,
      license: manifest.license,
      engines: manifest.engines,
      permissions: manifest.permissions ?? [],
      file,
      size: bytes.length,
      sha256,
    });
  }
  await writeFile(join(out, 'index.json'), JSON.stringify({ extensions: entries }, null, 2));
  return { entries, added };
}

async function main([command, ...args]) {
  if (command === 'check') {
    let failed = false;
    for (const folder of args.length ? args : await folders()) {
      const { errors, warnings } = await check(folder);
      failed ||= errors.length > 0;
      console.log(`${errors.length ? '✗' : '✓'} ${basename(resolve(folder))}`);
      for (const error of errors) console.log(`    error: ${error}`);
      for (const warning of warnings) console.log(`    warning: ${warning}`);
    }
    process.exitCode = failed ? 1 : 0;
  } else if (command === 'build' && args[0]) {
    const published = args[1] ? JSON.parse(await readFile(args[1], 'utf8')) : undefined;
    const { entries, added } = await build(args[0], published);
    console.log(`${entries.length} plugins, new packages: ${added.join(', ') || 'none'}`);
  } else {
    console.error('usage: plugins.mjs check [folder...] | build <out> [published index.json]');
    process.exitCode = 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await main(process.argv.slice(2));

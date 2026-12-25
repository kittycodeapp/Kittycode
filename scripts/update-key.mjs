/**
 * Says whether a signature was made with the key whose public half is built into the
 * application. A release signed with any other key would leave every copy of it unable to update.
 *   node scripts/update-key.mjs <signature file>
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const config = new URL('../apps/desktop/src-tauri/tauri.conf.json', import.meta.url);

/** Keys and signatures are minisign files in base64; bytes 2 to 9 of line two name the key. */
const keyId = (text) => {
  const line = Buffer.from(text.trim(), 'base64').toString('utf8').split('\n')[1] ?? '';
  return Buffer.from(line, 'base64').subarray(2, 10).toString('hex');
};

export function checkSignature(signature, name) {
  const { pubkey } = JSON.parse(readFileSync(config, 'utf8')).plugins.updater;
  if (keyId(pubkey).length !== 16)
    throw new Error('plugins.updater.pubkey in tauri.conf.json is not a public key');
  if (keyId(signature) !== keyId(pubkey))
    throw new Error(`${name} is signed with a key that does not belong to the built-in public key`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  try {
    checkSignature(readFileSync(file, 'utf8'), file);
  } catch (error) {
    console.log(`::error::${error.message}. See docs/releasing.md.`);
    process.exit(1);
  }
}

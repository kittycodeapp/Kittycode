/** One list out of what is installed and what the marketplace offers. */
import type { InstalledExtension, MarketListed, Permission } from '../ipc';

export interface Item {
  id: string;
  name: string;
  publisher: string;
  description: string;
  /** The installed version, or else the marketplace's. */
  version: string;
  /** The marketplace's version, when it is newer than the installed one. */
  update: string | null;
  permissions: Permission[];
  license: string;
  /** `null` when the marketplace does not say. */
  downloads: number | null;
  installed: InstalledExtension | null;
  /** Whether the marketplace has it, under this id. */
  listed: boolean;
}

export function isNewer(version: string, than: string): boolean {
  const numbers = (text: string) => text.split(/[-+]/)[0]!.split('.').map(Number);
  const [a, b] = [numbers(version), numbers(than)];
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  // A release comes after its own pre-releases.
  return !version.includes('-') && than.includes('-');
}

/** Installed extensions first, then the rest of the marketplace, the most downloaded on top. */
export function items(installed: InstalledExtension[], market: MarketListed[]): Item[] {
  const offered = new Map(market.map((listed) => [listed.entry.id, listed]));
  const own = installed.map((extension): Item => {
    const listed = offered.get(extension.id);
    offered.delete(extension.id);
    const { manifest } = extension;
    return {
      id: extension.id,
      name: manifest.displayName,
      publisher: manifest.publisher,
      description: manifest.description,
      version: manifest.version,
      update:
        listed && isNewer(listed.entry.version, manifest.version) ? listed.entry.version : null,
      permissions: manifest.permissions,
      license: manifest.license,
      downloads: listed?.downloads ?? null,
      installed: extension,
      listed: !!listed,
    };
  });
  const rest = [...offered.values()].map(({ entry, downloads }): Item => ({
    id: entry.id,
    name: entry.displayName,
    publisher: entry.publisher,
    description: entry.description,
    version: entry.version,
    update: null,
    permissions: entry.permissions,
    license: entry.license,
    downloads,
    installed: null,
    listed: true,
  }));
  rest.sort((a, b) => (b.downloads ?? 0) - (a.downloads ?? 0) || a.name.localeCompare(b.name));
  return [...own, ...rest];
}

/** Every word of the query has to appear somewhere. */
export function matches(item: Item, query: string): boolean {
  const text = `${item.name} ${item.id} ${item.description}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/** The project publishes its own under its name, which on GitHub is the organization's. */
export const publisherName = (publisher: string): string =>
  publisher === 'kittycode' ? 'KittyCode' : publisher;

/**
 * The marketplace only lists a publisher under the GitHub name that owns the code. For anything
 * else the name is just a word in a manifest, and nobody's page.
 */
export const publisherUrl = (item: Item): string | null =>
  item.listed
    ? `https://github.com/${item.publisher === 'kittycode' ? 'kittycodeapp' : item.publisher}`
    : null;

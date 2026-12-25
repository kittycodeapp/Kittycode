/** What a release brings, read from its notes. */
import releaseNotes from '../../../.github/release-notes.md?raw';

/** The points of a markdown list, without markup. Lines that go on are joined to their point. */
export function highlights(markdown: string): string[] {
  const points: string[] = [];
  let open = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (line.startsWith('- ')) {
      points.push(line.slice(2).trim());
      open = true;
    } else if (open && /^\s+\S/.test(line)) {
      points[points.length - 1] += ` ${line.trim()}`;
    } else open = false;
  }
  return points.map((point) => point.replace(/\*\*|[*`]/g, '').replace(/\[(.+?)\]\(.+?\)/g, '$1'));
}

/** The highlights this copy was built with, if they are about the version it says it is. */
export function builtInHighlights(version: string, notes: string = releaseNotes): string[] {
  const sections = notes.split(/^## /m);
  const section = sections.find((text) => text.split(/\r?\n/)[0]?.trim() === `New in ${version}`);
  return section ? highlights(section) : [];
}

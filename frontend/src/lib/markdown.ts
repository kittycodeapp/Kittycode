/**
 * The little Markdown a README of an extension needs, as data and never as HTML: strangers wrote
 * it. What is not understood stays as the text it is.
 */
export type Inline =
  | { type: 'text' | 'code'; text: string }
  | { type: 'strong' | 'emphasis'; children: Inline[] }
  | { type: 'link'; href: string; children: Inline[] };

export type Block =
  | { type: 'heading'; level: number; content: Inline[] }
  | { type: 'paragraph'; content: Inline[] }
  | { type: 'list'; ordered: boolean; items: Inline[][] }
  | { type: 'code'; text: string };

// Every repetition has a limit: without one, a file made for it would keep the window busy for
// minutes.
const INLINE =
  /`([^`\n]{1,500})`|\*\*([^*\n]{1,500})\*\*|!\[([^\]\n]{0,300})\]\([^)\s]{0,1000}\)|\[([^\]\n]{1,300})\]\(([^)\s]{1,1000})\)|\*([^*\n]{1,500})\*/g;

export function parseInline(text: string): Inline[] {
  const parts: Inline[] = [];
  const plain = (value: string) => {
    if (!value) return;
    const last = parts.at(-1);
    if (last?.type === 'text') last.text += value;
    else parts.push({ type: 'text', text: value });
  };
  let end = 0;
  for (const match of text.matchAll(INLINE)) {
    const [all, code, strong, image, label, href, emphasis] = match;
    plain(text.slice(end, match.index));
    end = match.index + all.length;
    if (code !== undefined) parts.push({ type: 'code', text: code });
    else if (strong !== undefined) parts.push({ type: 'strong', children: parseInline(strong) });
    // Pictures are not loaded from anywhere; their description stands in.
    else if (image !== undefined) plain(image);
    else if (label !== undefined && /^https:\/\//i.test(href!))
      parts.push({ type: 'link', href: href!, children: parseInline(label) });
    else if (label !== undefined) plain(label);
    else parts.push({ type: 'emphasis', children: parseInline(emphasis!) });
  }
  plain(text.slice(end));
  return parts;
}

export function parseMarkdown(markdown: string): Block[] {
  const blocks: Block[] = [];
  // A comment that is never closed reaches to the end.
  const lines = markdown.replace(/<!--[\s\S]*?(?:-->|$)/g, '').split(/\r?\n/);
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const close = () => {
    if (paragraph.length)
      blocks.push({ type: 'paragraph', content: parseInline(paragraph.join(' ')) });
    if (list)
      blocks.push({ type: 'list', ordered: list.ordered, items: list.items.map(parseInline) });
    paragraph = [];
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fence = /^\s*(```|~~~)/.exec(line)?.[1];
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const item = /^\s*(?:([-*+])|\d{1,3}[.)])\s+(.*)$/.exec(line);
    if (fence) {
      close();
      const code: string[] = [];
      while (++i < lines.length && !lines[i]!.trimStart().startsWith(fence)) code.push(lines[i]!);
      blocks.push({ type: 'code', text: code.join('\n') });
    } else if (heading) {
      close();
      blocks.push({
        type: 'heading',
        level: heading[1]!.length,
        // Closing '#'s are decoration.
        content: parseInline(
          heading[2]!
            .trimEnd()
            .replace(/(^|\s)#+$/, '')
            .trimEnd(),
        ),
      });
    } else if (item) {
      const ordered = item[1] === undefined;
      if (paragraph.length || (list && list.ordered !== ordered)) close();
      list ??= { ordered, items: [] };
      list.items.push(item[2]!);
    } else if (!line.trim()) {
      close();
    } else if (list && /^\s+/.test(line)) {
      // A point that goes on.
      list.items[list.items.length - 1] += ` ${line.trim()}`;
    } else {
      if (list) close();
      paragraph.push(line.trim());
    }
  }
  close();
  return blocks;
}

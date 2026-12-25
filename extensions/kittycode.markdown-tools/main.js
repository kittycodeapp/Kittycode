const { commands, editor, window } = kittycode;

const START = '<!-- toc -->';
const END = '<!-- /toc -->';

/** The lines outside fenced code blocks, where `#` and `|` mean something else. */
function* prose(lines) {
  let fence = null;
  for (const [index, line] of lines.entries()) {
    const mark = /^\s*(```|~~~)/.exec(line)?.[1];
    if (mark && (fence === null || fence === mark)) fence = fence === null ? mark : null;
    else if (fence === null) yield [index, line];
  }
}

/** The anchor GitHub makes for a heading. */
function anchor(title, used) {
  const slug = title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M} _-]/gu, '')
    .replace(/ /g, '-');
  const count = used.get(slug) ?? 0;
  used.set(slug, count + 1);
  return count ? `${slug}-${count}` : slug;
}

function contents(lines) {
  const used = new Map();
  const headings = [];
  for (const [, line] of prose(lines)) {
    const found = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (!found) continue;
    // Links and emphasis in a heading count with their text only.
    const title = found[2].replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`]/g, '');
    headings.push({ level: found[1].length, title, anchor: anchor(title, used) });
  }
  // The document's own title needs no entry.
  const listed = headings.filter((heading) => heading.level > 1);
  const top = Math.min(...listed.map((heading) => heading.level));
  return listed.map((h) => `${'  '.repeat(h.level - top)}- [${h.title}](#${h.anchor})`);
}

/** Puts the list between the markers, which it adds after the title when they are missing. */
function withContents(text) {
  const lines = text.split('\n');
  const block = [START, '', ...contents(lines), '', END];
  const start = lines.findIndex((line) => line.trim() === START);
  const end = lines.findIndex((line, i) => i > start && line.trim() === END);
  if (start >= 0 && end > start) lines.splice(start, end - start + 1, ...block);
  else {
    const title = lines.findIndex((line) => /^#\s/.test(line));
    lines.splice(title + 1, 0, ...(title < 0 ? [...block, ''] : ['', ...block]));
  }
  return lines.join('\n');
}

const cells = (line) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());

const isRule = (line) => /^\s*\|?(\s*:?-+:?\s*\|)+(\s*:?-+:?\s*)?$/.test(line);

function formatTable(rows) {
  const table = rows.map(cells);
  const columns = Math.max(...table.map((row) => row.length));
  const widths = Array.from({ length: columns }, (_, i) =>
    Math.max(3, ...table.map((row, r) => (r === 1 ? 0 : [...(row[i] ?? '')].length))),
  );
  return table.map((row, r) => {
    const padded = widths.map((width, i) => {
      const cell = row[i] ?? '';
      if (r !== 1) return cell + ' '.repeat(width - [...cell].length);
      const left = cell.startsWith(':') ? ':' : '-';
      const right = cell.endsWith(':') ? ':' : '-';
      return left + '-'.repeat(width - 2) + right;
    });
    return `| ${padded.join(' | ')} |`;
  });
}

function withTables(text) {
  const lines = text.split('\n');
  const open = new Map(prose(lines));
  const result = [...lines];
  for (const [index, line] of open) {
    // A table is a header, a rule below it and the rows that follow.
    if (!isRule(line) || !open.get(index - 1)?.includes('|')) continue;
    let end = index + 1;
    while (open.get(end)?.includes('|')) end++;
    result.splice(index - 1, end - index + 1, ...formatTable(lines.slice(index - 1, end)));
  }
  return result.join('\n');
}

async function rewrite(change) {
  const document = await editor.getActiveDocument();
  if (document?.languageId !== 'markdown')
    return window.showWarningMessage('Open a Markdown file first.');
  const result = change(document.text);
  if (result !== document.text) return editor.replaceDocument(result);
  return window.showInformationMessage('Nothing to change.');
}

exports.activate = () => {
  commands.registerCommand('kittycode.markdown-tools.toc', () => rewrite(withContents));
  commands.registerCommand('kittycode.markdown-tools.formatTables', () => rewrite(withTables));
};

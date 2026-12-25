import { openUrl } from '@tauri-apps/plugin-opener';
import { Fragment, type ReactNode } from 'react';
import { parseMarkdown, type Inline } from '../lib/markdown';
import { reportError } from '../state/ui';

function inline(parts: Inline[]): ReactNode {
  return parts.map((part, i) => {
    switch (part.type) {
      case 'text':
        return <Fragment key={i}>{part.text}</Fragment>;
      case 'code':
        return <code key={i}>{part.text}</code>;
      case 'strong':
        return <strong key={i}>{inline(part.children)}</strong>;
      case 'emphasis':
        return <em key={i}>{inline(part.children)}</em>;
      case 'link':
        return (
          <a
            key={i}
            href={part.href}
            // Where it leads is the stranger's choice, so it is shown before it is followed.
            title={part.href}
            onClick={(event) => {
              event.preventDefault();
              void openUrl(part.href).catch(reportError);
            }}
          >
            {inline(part.children)}
          </a>
        );
    }
  });
}

export function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown selectable">
      {parseMarkdown(text).map((block, i) => {
        if (block.type === 'code') return <pre key={i}>{block.text}</pre>;
        if (block.type === 'paragraph') return <p key={i}>{inline(block.content)}</p>;
        if (block.type === 'heading') {
          // The page has its own title above.
          const Heading = block.level < 3 ? 'h2' : 'h3';
          return <Heading key={i}>{inline(block.content)}</Heading>;
        }
        const List = block.ordered ? 'ol' : 'ul';
        return (
          <List key={i}>
            {block.items.map((item, j) => (
              <li key={j}>{inline(item)}</li>
            ))}
          </List>
        );
      })}
    </div>
  );
}

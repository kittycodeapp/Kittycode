/** Grammar loaded for each Monaco language id. */
import type { LanguageRegistration } from 'shiki/core';

interface Grammar {
  name: string;
  load: () => Promise<{ default: LanguageRegistration[] }>;
}

export const GRAMMARS: Record<string, Grammar> = {
  // The TSX and JSX grammars also cover plain TypeScript and JavaScript.
  typescript: { name: 'tsx', load: () => import('shiki/langs/tsx.mjs') },
  javascript: { name: 'jsx', load: () => import('shiki/langs/jsx.mjs') },
  rust: { name: 'rust', load: () => import('shiki/langs/rust.mjs') },
  html: { name: 'html', load: () => import('shiki/langs/html.mjs') },
  css: { name: 'css', load: () => import('shiki/langs/css.mjs') },
  scss: { name: 'scss', load: () => import('shiki/langs/scss.mjs') },
  less: { name: 'less', load: () => import('shiki/langs/less.mjs') },
  json: { name: 'jsonc', load: () => import('shiki/langs/jsonc.mjs') },
  python: { name: 'python', load: () => import('shiki/langs/python.mjs') },
  markdown: { name: 'markdown', load: () => import('shiki/langs/markdown.mjs') },
  yaml: { name: 'yaml', load: () => import('shiki/langs/yaml.mjs') },
  toml: { name: 'toml', load: () => import('shiki/langs/toml.mjs') },
  c: { name: 'c', load: () => import('shiki/langs/c.mjs') },
  cpp: { name: 'cpp', load: () => import('shiki/langs/cpp.mjs') },
  go: { name: 'go', load: () => import('shiki/langs/go.mjs') },
  shell: { name: 'shellscript', load: () => import('shiki/langs/shellscript.mjs') },
  xml: { name: 'xml', load: () => import('shiki/langs/xml.mjs') },
  sql: { name: 'sql', load: () => import('shiki/langs/sql.mjs') },
};

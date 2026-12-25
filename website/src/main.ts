import '@fontsource-variable/fredoka';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './style.css';
import { version } from '../../apps/desktop/src-tauri/tauri.conf.json';
import { initCat } from './cat';
import {
  addressOf,
  detect,
  DOWNLOADS,
  RELEASES,
  type Detected,
  type Download,
  type System,
} from './download';
import { DICTIONARIES, fill, type Key, type Language } from './i18n';
import { paint, posterOf, themeById, THEMES, type Theme } from './themes';

const one = <T extends Element = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const all = <T extends Element = HTMLElement>(selector: string) => [
  ...document.querySelectorAll<T>(selector),
];

/** Element with attributes and children; text is always set as text. */
function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.append(...children);
  return element;
}

const remember = {
  get: (key: string) => {
    try {
      return localStorage.getItem(`kittycode.${key}`);
    } catch {
      return null;
    }
  },
  set: (key: string, value: string) => {
    try {
      localStorage.setItem(`kittycode.${key}`, value);
    } catch {
      // Private windows may refuse; the choice then lasts for this visit.
    }
  },
};

let language: Language =
  (remember.get('language') as Language | null) ??
  (navigator.language.startsWith('de') ? 'de' : 'en');
let theme: Theme =
  themeById(remember.get('theme')) ??
  themeById(matchMedia('(prefers-color-scheme: dark)').matches ? 'purple' : 'candy')!;
let detected: Detected = { kind: 'unknown' };

const text = (key: Key, values: Record<string, string> = {}) =>
  fill(DICTIONARIES[language][key], { version, ...values });

/* Downloads */

const chosen = (): Download | undefined =>
  detected.kind === 'desktop'
    ? DOWNLOADS.find((d) => d.target === (detected as { target: string }).target)
    : undefined;

const SYSTEM_NAMES: Record<System, string> = { windows: 'Windows', mac: 'macOS', linux: 'Linux' };

function open(container: HTMLElement, state: boolean): void {
  const menu = container.querySelector<HTMLElement>('.menu');
  if (!menu) return;
  menu.hidden = !state;
  container.querySelector('.caret')!.setAttribute('aria-expanded', String(state));
}

/** The list closes with Escape and when the focus moves elsewhere. */
function closing(container: HTMLElement): void {
  container.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    open(container, false);
    container.querySelector<HTMLElement>('.caret')!.focus();
  });
  container.addEventListener('focusout', (event) => {
    if (!container.contains(event.relatedTarget as Node | null)) open(container, false);
  });
}

function downloadButton(container: HTMLElement, index: number): void {
  const download = chosen();
  const label = download
    ? text('download.for', { system: SYSTEM_NAMES[download.system] })
    : text(detected.kind === 'mobile' ? 'download.mobile' : 'download.unknown');
  const main = make(
    'a',
    { class: 'button main', href: download ? addressOf(download) : `${RELEASES}/latest` },
    label,
  );
  const menuId = `downloads-${index}`;
  const toggle = make('button', {
    type: 'button',
    class: 'button caret',
    'aria-expanded': 'false',
    'aria-controls': menuId,
    'aria-label': text('download.more'),
  });
  const items = DOWNLOADS.map((d) => {
    const link = make(
      'a',
      { href: addressOf(d) },
      make('span', {}, d.label),
      make('small', {}, d.extension),
    );
    if (d === download) link.setAttribute('aria-current', 'true');
    return make('li', {}, link);
  });
  const releases = make(
    'li',
    { class: 'releases' },
    make('a', { href: RELEASES }, text('download.all')),
  );
  const menu = make('ul', { id: menuId, class: 'menu' }, ...items, releases);
  menu.hidden = true;

  toggle.addEventListener('click', () => open(container, menu.hidden !== false));
  menu.addEventListener('click', () => open(container, false));
  container.replaceChildren(main, toggle, menu);
}

function showDownloads(): void {
  all('.get').forEach(downloadButton);
  const download = chosen();
  const note: Key = download
    ? `note.${download.target}`
    : detected.kind === 'mobile'
      ? 'note.mobile'
      : 'note.unknown';
  one('.get-note').textContent = text(note);
}

/* Languages */

function showTable(): void {
  const yes = () => text('languages.yes');
  const no = () => text('languages.no');
  // Narrow screens show each row on its own, so every cell carries the name of its column.
  const cell = (column: Key, value: string) =>
    make('td', { 'data-label': text(column), ...(value === no() ? { class: 'none' } : {}) }, value);
  const rows: [string, string, string][] = [
    ['Rust', 'rust-analyzer', 'LLDB'],
    ['TypeScript, JavaScript', 'typescript-language-server', no()],
    ['Python', 'Pyright', 'debugpy'],
    ['C, C++', text('languages.untried', { name: 'clangd' }), 'LLDB, GDB'],
    [
      'Go',
      text('languages.untried', { name: 'gopls' }),
      text('languages.untried', { name: 'Delve' }),
    ],
    [text('languages.web'), text('languages.their'), no()],
    [text('languages.other'), no(), no()],
  ];
  one('#table').replaceChildren(
    ...rows.map(([name, completion, debugging]) =>
      make(
        'tr',
        {},
        make('th', { scope: 'row' }, name),
        cell('languages.colors', yes()),
        cell('languages.completion', completion),
        cell('languages.debugging', debugging),
      ),
    ),
  );
}

/* Themes */

const demo = () => document.querySelector<HTMLIFrameElement>('#screen iframe');

function setTheme(next: Theme, keep: boolean): void {
  theme = next;
  paint(theme, document.documentElement);
  if (keep) remember.set('theme', theme.id);
  const poster = document.querySelector<HTMLImageElement>('#poster');
  if (poster) poster.src = posterOf(theme);
  demo()?.contentWindow?.postMessage({ theme: theme.id }, location.origin);
  for (const swatch of all('#swatches button'))
    swatch.setAttribute('aria-checked', String(swatch.dataset.theme === theme.id));
}

function swatch(of: Theme): HTMLButtonElement {
  const button = make('button', {
    type: 'button',
    role: 'radio',
    'data-theme': of.id,
  });
  const picture = make(
    'span',
    { class: 'mini', 'aria-hidden': 'true' },
    make('i'),
    make('i'),
    make('i'),
    make('i'),
  );
  picture.style.setProperty('--mini-bg', of.colors.bg!);
  picture.style.setProperty('--mini-side', of.colors.sidebar!);
  picture.style.setProperty('--mini-accent', of.colors.accent!);
  picture.style.setProperty('--mini-keyword', of.syntax.keyword!);
  picture.style.setProperty('--mini-string', of.syntax.string!);
  picture.style.setProperty('--mini-text', of.colors.text!);
  button.append(picture, make('span', {}, of.name));
  button.addEventListener('click', () => setTheme(of, true));
  return button;
}

/* Demo */

function startDemo(): void {
  if (demo()) return demo()!.focus();
  const frame = make('iframe', {
    src: `./demo/demo.html?theme=${theme.id}`,
    title: text('demo.alt'),
    allow: 'clipboard-read; clipboard-write; fullscreen',
  });
  frame.addEventListener('load', () => frame.focus());
  one('#screen').replaceChildren(frame);
  one('#full').hidden = !document.fullscreenEnabled;
}

/* Install */

function showSystem(system: System): void {
  for (const tab of all('[role=tab]'))
    tab.setAttribute('aria-selected', String(tab.dataset.system === system));
  for (const list of all('[data-steps]')) list.hidden = list.dataset.steps !== system;
}

/* Language */

function translate(): void {
  document.documentElement.lang = language;
  for (const element of all('[data-i18n]')) element.textContent = text(element.dataset.i18n as Key);
  one<HTMLImageElement>('#poster')?.setAttribute('alt', text('demo.alt'));
  showTable();
  showDownloads();
}

all('.get').forEach(closing);
one('#swatches').append(...THEMES.map(swatch));
setTheme(theme, false);
translate();
showSystem('windows');
initCat(one<SVGSVGElement>('#cat'));

one('#language').addEventListener('click', () => {
  language = language === 'en' ? 'de' : 'en';
  remember.set('language', language);
  translate();
});
one('#start').addEventListener('click', startDemo);
one('#try').addEventListener('click', () => {
  // Small screens keep the picture and its explanation.
  if (matchMedia('(min-width: 860px)').matches) startDemo();
  one('.window').scrollIntoView({ block: 'center', behavior: 'smooth' });
});
one('#full').addEventListener('click', () => void demo()?.requestFullscreen());
for (const tab of all('[role=tab]'))
  tab.addEventListener('click', () => showSystem(tab.dataset.system as System));

void detect(navigator as Parameters<typeof detect>[0]).then((result) => {
  detected = result;
  showDownloads();
  const download = chosen();
  if (download) showSystem(download.system);
});

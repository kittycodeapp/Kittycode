/**
 * Turns TextMate scopes into the syntax categories that themes color.
 *
 * Shiki is given one synthetic theme in which every category has its own marker color; the color
 * of a token then names its category. Real colors come from the Monaco theme, so switching
 * themes needs no re-tokenizing.
 */
import type { ThemeRegistration } from 'shiki/core';
import type { SyntaxKey } from '../themes/types';

/** Later, more specific selectors win over earlier ones, as in any TextMate theme. */
export const CATEGORY_SCOPES: [SyntaxKey, string[]][] = [
  ['comment', ['comment', 'punctuation.definition.comment']],
  ['string', ['string', 'punctuation.definition.string', 'markup.inline.raw']],
  ['regexp', ['string.regexp', 'constant.regexp']],
  [
    'keyword',
    ['keyword', 'storage', 'storage.type', 'storage.modifier', 'variable.language', 'markup.quote'],
  ],
  [
    'operator',
    ['keyword.operator', 'punctuation.accessor', 'storage.type.function.arrow'],
  ],
  ['number', ['constant.numeric', 'constant.numeric keyword.other.unit']],
  [
    'constant',
    [
      'constant',
      'constant.language',
      'constant.character.escape',
      'support.constant',
      'variable.other.constant',
      'variable.other.enummember',
      'keyword.other.unit',
    ],
  ],
  ['function', ['entity.name.function', 'support.function', 'entity.name.function.macro']],
  [
    'type',
    [
      'entity.name.type',
      'entity.name.class',
      'entity.name.namespace',
      'entity.other.inherited-class',
      'support.type',
      'support.class',
      'storage.type.primitive',
      'storage.type.numeric',
      'storage.type.built-in',
      'entity.name.section.toml',
      'support.type.property-name.table',
    ],
  ],
  ['variable', ['variable', 'meta.definition.variable', 'meta.embedded']],
  ['parameter', ['variable.parameter']],
  [
    'property',
    [
      'variable.other.property',
      'variable.object.property',
      'support.type.property-name',
      'meta.object-literal.key',
      'entity.name.tag.yaml',
      'support.type.property-name.toml',
    ],
  ],
  ['punctuation', ['punctuation', 'meta.brace']],
  ['tag', ['entity.name.tag', 'support.class.component']],
  ['attribute', ['entity.other.attribute-name', 'entity.other.attribute']],
  ['heading', ['markup.heading', 'markup.heading entity.name.section', 'markup.bold']],
  ['link', ['markup.underline.link', 'string.other.link']],
];

function marker(index: number): string {
  return `#0000${(index + 1).toString(16).padStart(2, '0')}`;
}

export const CLASSIFIER_THEME: ThemeRegistration = {
  name: 'purrsmith-classifier',
  type: 'dark',
  colors: { 'editor.foreground': '#ffffff', 'editor.background': '#000000' },
  settings: [
    { settings: { foreground: '#ffffff', background: '#000000' } },
    ...CATEGORY_SCOPES.map(([, scope], index) => ({
      scope,
      settings: { foreground: marker(index) },
    })),
  ],
};

export const CATEGORY_BY_COLOR = new Map<string, SyntaxKey>(
  CATEGORY_SCOPES.map(([category], index) => [marker(index), category]),
);

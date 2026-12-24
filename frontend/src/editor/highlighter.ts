import { EncodedTokenMetadata, INITIAL, type StateStack } from '@shikijs/vscode-textmate';
import * as monaco from 'monaco-editor';
import { createHighlighterCore, type HighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { SYNTAX_KEYS, type Theme } from '../themes/types';
import { CATEGORY_BY_COLOR, CLASSIFIER_THEME } from './classifier';
import { GRAMMARS } from './grammars';

const MAX_LINE = 4000;

class LineState implements monaco.languages.IState {
  constructor(readonly stack: StateStack) {}
  clone() {
    return new LineState(this.stack);
  }
  equals(other: monaco.languages.IState) {
    return other === this || (other instanceof LineState && other.stack.equals(this.stack));
  }
}

let highlighter: Promise<HighlighterCore> | null = null;
const loaded = new Map<string, Promise<void>>();

function core(): Promise<HighlighterCore> {
  highlighter ??= createHighlighterCore({
    themes: [CLASSIFIER_THEME],
    langs: [],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  });
  return highlighter;
}

async function load(languageId: string): Promise<void> {
  const grammar = GRAMMARS[languageId];
  if (!grammar) return;
  const shiki = await core();
  await shiki.loadLanguage((await grammar.load()).default);
  const { colorMap } = shiki.setTheme(CLASSIFIER_THEME.name!);
  const categories = colorMap.map((color) => CATEGORY_BY_COLOR.get(color.toLowerCase()) ?? '');
  const textmate = shiki.getLanguage(grammar.name);

  monaco.languages.setTokensProvider(languageId, {
    getInitialState: () => new LineState(INITIAL),
    tokenize(line, state) {
      const { stack } = state as LineState;
      if (line.length > MAX_LINE)
        return { tokens: [{ startIndex: 0, scopes: '' }], endState: state };
      const result = textmate.tokenizeLine2(line, stack, 250);
      const tokens: monaco.languages.IToken[] = [];
      for (let i = 0; i < result.tokens.length; i += 2) {
        const color = EncodedTokenMetadata.getForeground(result.tokens[i + 1]!);
        tokens.push({ startIndex: result.tokens[i]!, scopes: categories[color] ?? '' });
      }
      return { tokens, endState: new LineState(result.ruleStack) };
    },
  });
}

/** Loads syntax highlighting for a language once. Must finish before a model is created. */
export function ensureHighlighting(languageId: string): Promise<void> {
  let pending = loaded.get(languageId);
  if (!pending) {
    pending = load(languageId).catch((error: unknown) => {
      // A broken grammar leaves the file readable as plain text.
      console.error(`highlighting for ${languageId}`, error);
    });
    loaded.set(languageId, pending);
  }
  return pending;
}

const hex = (color: string) => color.slice(1);

export function defineMonacoTheme(theme: Theme): void {
  const c = theme.colors;
  const transparent = '#00000000';
  // Monaco's widgets cannot blur what is behind them, so they must be opaque to stay readable.
  const popup = c.popup.slice(0, 7);
  const rules: monaco.editor.ITokenThemeRule[] = SYNTAX_KEYS.map((key) => ({
    token: key,
    foreground: hex(theme.syntax[key]),
    fontStyle: key === 'comment' ? 'italic' : key === 'heading' ? 'bold' : '',
  }));
  monaco.editor.defineTheme(theme.id, {
    base: theme.appearance === 'light' ? 'vs' : 'vs-dark',
    inherit: true,
    rules: [{ token: '', foreground: hex(c.text) }, ...rules],
    colors: {
      'editor.background': transparent,
      'editor.foreground': c.text,
      'editorGutter.background': transparent,
      'minimap.background': transparent,
      'editorLineNumber.foreground': c.lineNumber,
      'editorLineNumber.activeForeground': c.text,
      'editorCursor.foreground': c.accent,
      'editor.selectionBackground': c.selection,
      'editor.lineHighlightBackground': c.lineHighlight,
      'editor.lineHighlightBorder': transparent,
      'editor.findMatchBackground': c.findMatch,
      'editor.findMatchHighlightBackground': c.findMatch,
      'editorIndentGuide.background1': c.border,
      // Nested brackets take turns through three of the theme's syntax colors.
      'editorBracketHighlight.foreground1': theme.syntax.keyword,
      'editorBracketHighlight.foreground2': theme.syntax.function,
      'editorBracketHighlight.foreground3': theme.syntax.type,
      'editorBracketHighlight.unexpectedBracket.foreground': c.error,
      'editorWhitespace.foreground': c.border,
      'editorWidget.background': popup,
      'editorWidget.border': c.border,
      'editorHoverWidget.background': popup,
      'editorHoverWidget.border': c.border,
      'editorSuggestWidget.background': popup,
      'editorSuggestWidget.border': c.border,
      'editorSuggestWidget.foreground': c.text,
      'editorSuggestWidget.selectedBackground': c.accentSoft,
      'editorSuggestWidget.selectedForeground': c.text,
      'editorSuggestWidget.highlightForeground': c.accent,
      'editorStickyScroll.background': popup,
      'editorError.foreground': c.error,
      'editorWarning.foreground': c.warning,
      'editorInfo.foreground': c.info,
      'input.background': c.input,
      'input.foreground': c.text,
      'input.border': c.border,
      focusBorder: c.accent,
      'list.hoverBackground': c.hover,
      'list.focusBackground': c.accentSoft,
      'list.activeSelectionBackground': c.accentSoft,
      'menu.background': popup,
      'menu.foreground': c.text,
      'menu.selectionBackground': c.accentSoft,
      'menu.selectionForeground': c.text,
      'peekView.border': c.accent,
      'peekViewEditor.background': popup,
      'peekViewResult.background': popup,
      'peekViewTitle.background': popup,
      'diffEditor.insertedTextBackground': `${c.added.slice(0, 7)}2e`,
      'diffEditor.removedTextBackground': `${c.deleted.slice(0, 7)}2e`,
      'scrollbar.shadow': transparent,
      'scrollbarSlider.background': `${c.textMuted.slice(0, 7)}33`,
      'scrollbarSlider.hoverBackground': `${c.textMuted.slice(0, 7)}55`,
      'scrollbarSlider.activeBackground': `${c.textMuted.slice(0, 7)}77`,
    },
  });
}

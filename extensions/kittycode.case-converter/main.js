const { commands, editor, window } = kittycode;

/** The words of a name, however it is written: `fooBar`, `foo_bar`, `Foo Bar`, `HTTPServer`. */
const words = (name) =>
  name
    .replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());

const capital = (word) => word[0].toUpperCase() + word.slice(1);

const STYLES = {
  camel: (list) => list.map((word, i) => (i ? capital(word) : word)).join(''),
  pascal: (list) => list.map(capital).join(''),
  snake: (list) => list.join('_'),
  kebab: (list) => list.join('-'),
  constant: (list) => list.join('_').toUpperCase(),
};

/** Every line of the selection is one name; its indentation stays. */
const convert = (text, style) =>
  text
    .split('\n')
    .map((line) => {
      const [, before, name, after] = /^(\s*)(.*?)(\s*)$/.exec(line);
      const list = words(name);
      return list.length ? before + style(list) + after : line;
    })
    .join('\n');

exports.activate = () => {
  for (const [name, style] of Object.entries(STYLES))
    commands.registerCommand(`kittycode.case-converter.${name}`, async () => {
      const document = await editor.getActiveDocument();
      if (!document?.selectedText) return window.showWarningMessage('Select a name first.');
      return editor.replaceSelection(convert(document.selectedText, style));
    });
};

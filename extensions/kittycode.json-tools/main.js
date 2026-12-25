const { commands, editor, window } = kittycode;

const sortKeys = (value) =>
  Array.isArray(value)
    ? value.map(sortKeys)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, sortKeys(value[key])]),
        )
      : value;

/** Rewrites the selected JSON, or the whole file when nothing is selected. */
async function rewrite(write) {
  const document = await editor.getActiveDocument();
  if (!document) return window.showWarningMessage('Open a file first.');
  const selected = document.selectedText;
  let value;
  try {
    value = JSON.parse(selected || document.text);
  } catch (error) {
    return window.showErrorMessage(`This is not valid JSON: ${error.message}`);
  }
  if (selected) return editor.replaceSelection(write(value));
  return editor.replaceDocument(`${write(value)}\n`);
}

exports.activate = () => {
  const register = (name, write) =>
    commands.registerCommand(`kittycode.json-tools.${name}`, () => rewrite(write));
  register('format', (value) => JSON.stringify(value, null, 2));
  register('minify', (value) => JSON.stringify(value));
  register('sortKeys', (value) => JSON.stringify(sortKeys(value), null, 2));
};

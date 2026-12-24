// An extension is one script. `purrsmith` is its whole view of the IDE, and every call that
// reads or changes something needs a permission listed in extension.json.
const { commands, configuration, editor, window } = purrsmith;

exports.activate = () => {
  commands.registerCommand('examples.text-tools.sortLines', async () => {
    const document = await editor.getActiveDocument();
    const selected = document?.selectedText;
    if (!selected) return window.showWarningMessage('Select the lines to sort first.');

    const ignoreCase = await configuration.get('examples.text-tools.ignoreCase');
    const sensitivity = ignoreCase ? 'accent' : 'variant';
    const lines = selected.replace(/\n$/, '').split('\n');
    lines.sort((a, b) => a.localeCompare(b, undefined, { sensitivity }));
    await editor.replaceSelection(lines.join('\n') + (selected.endsWith('\n') ? '\n' : ''));
  });

  commands.registerCommand('examples.text-tools.countWords', async () => {
    const document = await editor.getActiveDocument();
    if (!document) return window.showWarningMessage('Open a file first.');
    const text = document.selectedText || document.text;
    const words = text.split(/\s+/).filter(Boolean).length;
    await window.showInformationMessage(`${words} ${words === 1 ? 'word' : 'words'}`);
  });
};

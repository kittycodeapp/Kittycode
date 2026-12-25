const { commands, editor, window } = kittycode;

const base64Encode = (text) =>
  btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(''));

const base64Decode = (text) => {
  const bytes = Uint8Array.from(atob(text.trim()), (char) => char.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
};

async function rewrite(change) {
  const document = await editor.getActiveDocument();
  if (!document?.selectedText) return window.showWarningMessage('Select some text first.');
  let result;
  try {
    result = change(document.selectedText);
  } catch {
    return window.showErrorMessage('The selection cannot be decoded.');
  }
  return editor.replaceSelection(result);
}

exports.activate = () => {
  const register = (name, change) =>
    commands.registerCommand(`kittycode.encode-decode.${name}`, () => rewrite(change));
  register('base64Encode', base64Encode);
  register('base64Decode', base64Decode);
  register('urlEncode', encodeURIComponent);
  register('urlDecode', decodeURIComponent);
};

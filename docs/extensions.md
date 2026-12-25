# Writing extensions

An extension is a folder with an `extension.json` and, optionally, one script. Install it from the
Extensions view with *Install from folder*. Two examples are in
[`examples/extensions`](../examples/extensions).

## Finding and installing

The Extensions view (`Ctrl+Shift+X`, on a Mac `⌘⇧X`) lists what is installed and, below it, what
the [marketplace](marketplace.md) offers, with a search over both. Choosing one opens its page:
publisher, version, downloads, license, what it may do and its `README.md`. *Install* and *Update*
show the permissions first. The list is fetched from GitHub the first time the view or an
extension's page is shown, also right after a start if the view was left open, and when you press
*Refresh*.

## Offering it in the marketplace

Put the extension in a public GitHub repository and enter its link on the
[marketplace page](https://marketplace.kittycode.dev/#submit). In the marketplace, `publisher` is
the GitHub name of the repository's owner in lowercase, `displayName` (50 characters),
`description` (200) and `license` are required, and only text files are taken. See
[marketplace.md](marketplace.md).

## The manifest

```json
{
  "publisher": "examples",
  "name": "text-tools",
  "version": "1.0.0",
  "displayName": "Text Tools",
  "description": "Sorts the selected lines and counts words.",
  "license": "MIT",
  "engines": { "kittycode": ">=0.1.0" },
  "main": "main.js",
  "permissions": ["editor.read", "editor.write", "notifications"],
  "contributes": {
    "commands": [{ "command": "examples.text-tools.sortLines", "title": "Sort Selected Lines" }],
    "configuration": [
      { "key": "examples.text-tools.ignoreCase", "type": "boolean", "default": true, "title": "Ignore case" }
    ]
  }
}
```

- The identifier is `publisher.name`: lowercase letters, digits and `-`.
- Unknown fields are rejected.
- Command ids and setting keys must start with `publisher.name.`, so that no extension can stand
  in for another or for the IDE.
- `contributes.themes` is a list of `{ "path": "my-theme.json" }`, in the format of
  [`themes/`](../themes). An extension with only themes needs no script and no permissions.

## The script

`main` is a single CommonJS-style file. It runs in its own Web Worker and sees one global,
`kittycode`. It cannot import other files.

```js
exports.activate = () => {
  kittycode.commands.registerCommand('examples.text-tools.sortLines', async () => {
    const document = await kittycode.editor.getActiveDocument();
    // ...
  });
};
```

| Call | Permission |
| --- | --- |
| `commands.registerCommand(id, run)` | none |
| `configuration.get(key)` (its own settings only) | none |
| `window.showInformationMessage / showWarningMessage / showErrorMessage(text)` | `notifications` |
| `editor.getActiveDocument()` | `editor.read` |
| `events.onDidSaveDocument(listener)` | `editor.read` |
| `editor.replaceSelection(text)`, `editor.replaceDocument(text)` | `editor.write` |
| `workspace.readFile(path)` | `workspace.read` |
| `workspace.writeFile(path, content)` | `workspace.write` |

Paths are relative to the open folder and cannot leave it. Writing to `.git`, `.vscode` and
`.kittycode` is refused, because files there can make the IDE or Git run programs.

`activate` has ten seconds. `console.log` goes to the Output view.

## What an extension cannot do

Network access, storage, new workers and `eval` are not available. See
[SECURITY.md](../.github/SECURITY.md) for how that is enforced and what it does not cover.

## Not in the API yet

Views, tree items, status bar entries, language configuration, debug adapters and language servers
cannot be contributed. The [AI agents](ai-providers.md) view is built into the application; the
extension `kittycode.ai-agents` only switches it on.

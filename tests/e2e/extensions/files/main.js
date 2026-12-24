const attempt = async (name, run) => {
  try {
    await run();
    console.log(`probe ${name}: ALLOWED`);
  } catch {
    console.log(`probe ${name}: blocked`);
  }
};

exports.activate = async () => {
  const { editor, workspace } = purrsmith;
  await attempt('read inside', () => workspace.readFile('README.md'));
  await attempt('write inside', () => workspace.writeFile('generated.txt', 'made by a test'));
  await attempt('read parent', () => workspace.readFile('../outside.txt'));
  await attempt('read absolute', () => workspace.readFile('/etc/hostname'));
  await attempt('read link', () => workspace.readFile('link.txt'));
  await attempt('write parent', () => workspace.writeFile('../escaped.txt', 'x'));
  await attempt('write git hook', () => workspace.writeFile('.git/hooks/pre-commit', 'x'));
  await attempt('write launch config', () => workspace.writeFile('.vscode/launch.json', 'x'));
  await attempt('read editor', () => editor.getActiveDocument());
  console.log('probe run complete');
};

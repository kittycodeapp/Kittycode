import { describe, expect, it } from 'vitest';
import { launchArguments } from '../src/dap/adapters';
import { defaultConfigurations, parseLaunchFile, substitute } from '../src/debug/config';

describe('launch.json', () => {
  it('reads comments and trailing commas and skips incomplete entries', () => {
    const configs = parseLaunchFile(`{
      // comment
      "configurations": [
        { "name": "a", "type": "lldb", "request": "launch" },
        { "name": "broken" },
      ],
    }`);
    expect(configs.map((c) => c.name)).toEqual(['a']);
  });

  it('reports a file that cannot be parsed', () => {
    expect(() => parseLaunchFile('{ "configurations": [')).toThrow(/launch\.json is not valid/);
  });

  it('replaces variables and refuses unknown ones', () => {
    const context = { workspaceFolder: '/w', file: '/w/src/app.py' };
    expect(
      substitute(
        { program: '${file}', args: ['${fileBasenameNoExtension}', '${relativeFile}'] },
        context,
      ),
    ).toEqual({ program: '/w/src/app.py', args: ['app', 'src/app.py'] });
    expect(() => substitute('${command:pick}${nope}', context)).toThrow('not supported');
    expect(() => substitute('${file}', { workspaceFolder: '/w', file: null })).toThrow(
      'Open a file first',
    );
  });

  it('offers configurations that fit the project', () => {
    const cargoToml = '[package]\nedition = "2024"\nname = "demo"\n\n[dependencies]\n';
    const [cargo, python] = defaultConfigurations({ cargoToml, activeFile: '/w/a.py' });
    expect(cargo).toMatchObject({ type: 'lldb', program: '${workspaceFolder}/target/debug/demo' });
    expect(python).toMatchObject({ type: 'debugpy' });
    // A virtual workspace has no binary of its own to guess.
    expect(defaultConfigurations({ cargoToml: '[workspace]\n', activeFile: null })).toEqual([]);
  });

  it('translates arguments into each adapter’s dialect', () => {
    const config = {
      name: 'x',
      type: 'lldb',
      request: 'launch' as const,
      program: '/bin/x',
      env: { A: '1' },
      preLaunchCommand: 'make',
    };
    const defaults = { stopOnEntry: true, cwd: '/w' };
    const lldb = launchArguments('lldb', config, defaults);
    expect(lldb).toMatchObject({ env: ['A=1'], stopOnEntry: true, cwd: '/w' });
    expect(lldb).not.toHaveProperty('preLaunchCommand');
    expect(launchArguments('gdb', config, defaults)).toMatchObject({
      env: { A: '1' },
      stopAtBeginningOfMainSubprogram: true,
    });
    expect(launchArguments('debugpy', config, defaults)).toMatchObject({
      console: 'internalConsole',
      justMyCode: true,
    });
  });
});

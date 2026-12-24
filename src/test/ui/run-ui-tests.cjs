/**
 * Runs the UI suites with a temporary home folder: Quick Prompt keeps the clipboard history
 * in ~/.quickprompt, so the tests would otherwise read and overwrite your own.
 *
 * Usage: node src/test/ui/run-ui-tests.cjs [compiled test files] [extest options]
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const args = process.argv.slice(2);
const optionsAt = args.findIndex(arg => arg.startsWith('-'));
const files = optionsAt < 0 ? args : args.slice(0, optionsAt);
const options = optionsAt < 0 ? [] : args.slice(optionsAt);

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'quick-prompt-home-'));
const env = { ...process.env, HOME: home, USERPROFILE: home, QUICK_PROMPT_UI_HOME: home };
for (const name of Object.keys(env)) {
    // Inherited from a VS Code terminal or agent, these break the VS Code under test.
    if (/^(ELECTRON_|VSCODE_)/.test(name)) { delete env[name]; }
}

const result = spawnSync(process.execPath, [
    require.resolve('vscode-extension-tester/out/cli.js'), 'setup-and-run',
    ...(files.length > 0 ? files : ['out/test/ui/**/*.test.js']),
    '-e', '.vscode-test/extensions', '-c', '1.96.0', ...options,
], { env, stdio: 'inherit' });

// The tests replace the clipboard. Leave a text too short for the clipboard history, so that
// the VS Code you work in does not record test content.
const [copy, ...copyArgs] = process.platform === 'win32' ? ['clip']
    : process.platform === 'darwin' ? ['pbcopy'] : ['xclip', '-selection', 'clipboard'];
spawnSync(copy, copyArgs, { input: 'ui-test', stdio: ['pipe', 'ignore', 'ignore'] });

try {
    fs.rmSync(home, { recursive: true, force: true });
} catch {
    // VS Code may still hold a handle during shutdown on Windows.
}
process.exit(result.status ?? 1);

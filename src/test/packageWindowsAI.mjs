// Local Windows x64 diagnostic package. The normal publish workflow is independent.
// Start from built outputs, then stage the native text-generation dependency tree.
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw new Error('Run with Windows x64 Node and a clean Windows npm ci installation.');
}
const root = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const output = path.join(root, '.vscode-test');
fs.mkdirSync(output, { recursive: true });
const stage = fs.mkdtempSync(path.join(output, 'windows-ai-'));
const packages = new Set();

function findPackage(name, from) {
    for (let dir = from; ; dir = path.dirname(dir)) {
        const candidate = path.join(dir, 'node_modules', name);
        if (fs.existsSync(path.join(candidate, 'package.json'))) { return candidate; }
        if (dir === root || dir === path.dirname(dir)) { return; }
    }
}

function stageDependency(name, from, optional = false) {
    const dir = findPackage(name, from);
    if (!dir) {
        if (optional) { return; }
        throw new Error('Missing dependency ' + name);
    }
    if (packages.has(dir)) { return; }
    packages.add(dir);
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    for (const dep of Object.keys(pkg.dependencies ?? {})) { stageDependency(dep, dir); }
    for (const dep of Object.keys(pkg.optionalDependencies ?? {})) { stageDependency(dep, dir, true); }
    const target = path.join(stage, 'dist', 'ai', path.relative(root, dir));
    fs.cpSync(dir, target, {
        recursive: true,
        filter(file) {
            const relative = path.relative(dir, file).split(path.sep).join('/');
            if (relative === 'node_modules' || relative.endsWith('.map')) { return false; }
            if (name === 'onnxruntime-node' && /^bin\/napi-v\d+\/[^/]+/.test(relative)) {
                return /^bin\/napi-v\d+\/win32(\/x64(\/.*)?)?$/.test(relative);
            }
            // Text generation here uses the Node CPU backend.
            return name !== 'onnxruntime-web' || !relative.endsWith('.wasm');
        }
    });
}

try {
    for (const item of ['README.md', 'LICENSE', 'CHANGELOG.md', 'dist', 'i18n', 'docs', 'skills',
        'package.nls.json', 'package.nls.zh-tw.json', 'package.nls.zh-cn.json']) {
        fs.cpSync(path.join(root, item), path.join(stage, item), { recursive: true });
    }
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    delete pkg.scripts['vscode:prepublish'];
    fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify(pkg, null, 2));
    stageDependency('@huggingface/transformers', path.resolve(root));
    const vsce = path.join(root, 'node_modules', '@vscode', 'vsce');
    const bin = JSON.parse(fs.readFileSync(path.join(vsce, 'package.json'), 'utf8')).bin;
    execFileSync(process.execPath, [path.join(vsce, typeof bin === 'string' ? bin : bin.vsce),
        'package', '--target', 'win32-x64', '--no-dependencies',
        '--out', path.join(output, 'quick-prompt-windows-test.vsix')], { cwd: stage, stdio: 'inherit' });
} finally {
    fs.rmSync(stage, { recursive: true, force: true });
}

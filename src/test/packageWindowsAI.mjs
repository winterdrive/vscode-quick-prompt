// Local Windows x64 diagnostic package. The normal publish workflow is independent.
// Start from built outputs, then stage the native text-generation dependency tree.
import { buildSync } from 'esbuild';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw new Error('Run with Windows x64 Node and a clean Windows npm ci installation.');
}
const root = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
const experiment = path.join(root, 'experiments', 'local-ai');
const output = path.join(root, '.vscode-test');
fs.mkdirSync(output, { recursive: true });
const stage = fs.mkdtempSync(path.join(output, 'windows-ai-'));
const packages = new Set();

function findPackage(name, from) {
    for (let dir = from; ; dir = path.dirname(dir)) {
        const candidate = path.join(dir, 'node_modules', name);
        if (fs.existsSync(path.join(candidate, 'package.json'))) { return candidate; }
        if (dir === experiment || dir === path.dirname(dir)) { return; }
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
    const target = path.join(stage, 'dist', 'ai', path.relative(experiment, dir));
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
    const local = JSON.parse(fs.readFileSync(path.join(experiment, 'contributions.json'), 'utf8'));
    const properties = pkg.contributes.configuration.properties;
    properties['quickPrompt.ai.provider'].enum.push('local-qwen');
    properties['quickPrompt.ai.provider'].enumDescriptions.push('%config.ai.provider.localQwen%');
    Object.assign(properties, local.properties);
    pkg.contributes.commands.push(local.command);
    pkg.displayName += ' (Experimental Local AI)';
    for (const [locale, labels] of Object.entries(local.labels)) {
        const file = path.join(stage, locale === 'en' ? 'package.nls.json' : 'package.nls.' + locale + '.json');
        const original = JSON.parse(fs.readFileSync(file, 'utf8'));
        fs.writeFileSync(file, JSON.stringify({ ...original, ...labels }, null, 4));
    }
    buildSync({
        entryPoints: [path.join(experiment, 'aiWorker.ts')],
        outfile: path.join(stage, 'dist', 'ai', 'aiWorker.js'),
        format: 'cjs', platform: 'node', target: 'node18',
    });
    delete pkg.scripts['vscode:prepublish'];
    fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify(pkg, null, 2));
    stageDependency('@huggingface/transformers', experiment);
    const vsce = path.join(root, 'node_modules', '@vscode', 'vsce');
    const bin = JSON.parse(fs.readFileSync(path.join(vsce, 'package.json'), 'utf8')).bin;
    execFileSync(process.execPath, [path.join(vsce, typeof bin === 'string' ? bin : bin.vsce),
        'package', '--target', 'win32-x64', '--no-dependencies',
        '--out', path.join(output, 'quick-prompt-windows-test.vsix')], { cwd: stage, stdio: 'inherit' });
} finally {
    fs.rmSync(stage, { recursive: true, force: true });
}

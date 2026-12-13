import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

if (!process.argv[2]) { throw new Error('Expected the path to a standard VSIX'); }
const vsix = resolve(process.argv[2]);
const archive = (entry) => process.platform === 'win32'
    ? execFileSync('tar.exe', entry ? ['-xOf', vsix, entry] : ['-tf', vsix], { encoding: 'utf8' })
    : execFileSync('unzip', entry ? ['-p', vsix, entry] : ['-Z1', vsix], { encoding: 'utf8' });
const files = archive().trim().split(/\r?\n/);
const blocked = files.filter(f => /\/(experiments|node_modules|@huggingface|onnxruntime[^/]*|sharp)\/|\/aiWorker\.|\.onnx$/i.test(f));
assert.deepEqual(blocked, [], 'Unexpected runtime files: ' + blocked.slice(0, 5).join(', '));
for (const f of ['extension.js', 'ai/openAIClient.js', 'mcp/index.js']) {
    assert(files.includes('extension/dist/' + f), 'Missing ' + f);
}
const manifest = JSON.parse(archive('extension/package.json'));
const settings = manifest.contributes.configuration.properties;
assert.equal(settings['quickPrompt.ai.enabled'].default, false);
assert.equal(settings['quickPrompt.ai.features.titleGeneration'].default, false);
assert.equal(settings['quickPrompt.ai.provider'].default, 'none');
assert.deepEqual(settings['quickPrompt.ai.provider'].enum, ['none', 'openai-compatible']);
assert(!settings['quickPrompt.ai.localModel'] && !settings['quickPrompt.ai.enableThinking']);
assert(!manifest.dependencies['@huggingface/transformers']);
assert(!manifest.contributes.commands.some(c => c.command === 'quickPrompt.clearModelCache'));
console.log('Standard VSIX verified. First-sentence titles and optional API only.');

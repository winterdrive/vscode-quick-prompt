// Run after npm run build:mcp. Pass a deployed index.js to exercise a packaged VSIX.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ListRootsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

const server = path.resolve(process.argv[2] ?? 'dist/mcp/index.js');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'quickprompt-stdio-'));
const root = path.join(home, 'work tree');
const other = path.join(home, 'other');
fs.mkdirSync(root);
fs.mkdirSync(other);
fs.writeFileSync(path.join(home, '.quickprompt-mcp-state.json'), JSON.stringify({ lastWorkspaceRoot: other }));
const clients = [];
let roots = [{ uri: pathToFileURL(other).href }];
async function connect(args, advertiseRoots = true) {
    const client = new Client({ name: 'qp-smoke', version: '1' },
        { capabilities: advertiseRoots ? { roots: { listChanged: true } } : {} });
    if (advertiseRoots) { client.setRequestHandler(ListRootsRequestSchema, () => ({ roots })); }
    clients.push(client);
    await client.connect(new StdioClientTransport({
        command: process.execPath, args: [server, ...args], stderr: 'ignore',
        env: { HOME: home, USERPROFILE: home }
    }));
    return client;
}
async function call(client, name, args = {}) {
    const result = await client.callTool({ name, arguments: args });
    return JSON.parse(result.content[0].text);
}
async function waitUntil(fn) {
    for (let i = 0; i < 50; i++) {
        if (await fn()) { return; }
        await new Promise(resolve => setTimeout(resolve, 30));
    }
    assert.fail('Roots update did not settle');
}
try {
    const args = ['--workspace-root', root, '--pin-workspace'];
    const [a, b] = await Promise.all([connect(args), connect(args)]);
    const names = (await a.listTools()).tools.map(t => t.name);
    assert(!names.includes('get_clipboard_item'));
    assert.equal((await call(a, 'get_clipboard_item', { index: 0 })).success, false);
    const created = await call(a, 'create_prompt', { title: 'Review', content: 'start' });
    assert.equal(created.data.workspaceUri, pathToFileURL(root).href);
    const id = created.data.id;
    assert.equal((await call(b, 'search_prompts_fuzzy', { query: 'Review' })).data.total, 1);
    assert.equal((await call(b, 'get_prompt', { id })).data.content, 'start');
    const edits = ['one', 'two'];
    const results = await Promise.all([a, b].map((c, i) => call(c, 'edit_prompt', { id, content: edits[i] })));
    for (const [i, result] of results.entries()) {
        if (!result.success) {
            assert.match(result.message, /busy/);
            assert((await call(a, 'edit_prompt', { id, content: edits[i] })).success);
        }
    }
    const history = (await call(b, 'list_versions', { promptId: id })).data.versions;
    assert.deepEqual(history.map(v => v.contentPreview).sort(), ['one', 'start', 'two']);
    assert.equal((await call(a, 'get_prompt', { id })).data.content, history[0].contentPreview);
    const first = { promptId: id, versionId: history[2].versionId };
    assert.equal((await call(a, 'get_version', first)).data.version.content, 'start');
    assert((await call(b, 'apply_version', first)).success);
    assert.equal((await call(a, 'get_prompt', { id })).data.meta.totalVersions, 4);
    assert.equal((await call(a, 'copy_prompt_content', { id })).data.content, 'start');
    assert.equal((await call(a, 'create_prompt', { title: 'PII', content: 'private@example.com' })).success, false);
    const file = path.join(root, '.vscode', 'prompts.json');
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    stored[0].privacyMeta = { maskedAt: 1, types: ['EMAIL'] };
    stored[0].content = '[EMAIL-1]';
    fs.writeFileSync(file, JSON.stringify(stored));
    assert.equal((await call(a, 'get_version', first)).success, false);
    assert.equal((await call(a, 'list_versions', { promptId: id })).success, false);
    assert.equal((await call(a, 'apply_version', first)).success, false);
    assert.equal((await call(b, 'get_prompt', { id })).data.content, '[EMAIL-1]');
    stored[0].content = 'private@example.com';
    fs.writeFileSync(file, JSON.stringify(stored));
    assert.equal((await call(b, 'get_prompt', { id })).success, false);
    assert.equal((await call(a, 'list_prompts')).data.prompts[0].contentPreview, '[sensitive]');
    assert(!fs.existsSync(path.join(other, '.vscode')));
    const unbound = await connect([], false);
    assert.equal((await call(unbound, 'list_prompts')).success, false);
    roots = [{ uri: pathToFileURL(root).href }, { uri: pathToFileURL(other).href }];
    const dynamic = await connect([]);
    await waitUntil(async () => (await call(dynamic, 'list_prompts')).data?.total === 1);
    assert.equal((await call(dynamic, 'create_prompt', { title: 'No scope', content: 'x' })).success, false);
    roots = [];
    await dynamic.sendRootsListChanged();
    await waitUntil(async () => (await call(dynamic, 'list_prompts')).success === false);
    await a.sendRootsListChanged();
    assert.equal((await call(a, 'list_prompts')).data.total, 1);
    console.log('PASS: pinned worktree, clipboard boundary, concurrent edits, restore, dynamic and empty roots');
} finally {
    await Promise.all(clients.map(client => client.close()));
    fs.rmSync(home, { recursive: true, force: true });
}

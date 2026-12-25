/**
 * UI tests of the Quick Prompt panel in the real VS Code Agents Window, with real mouse and keyboard input.
 *
 *   npm run test:agents              all parts, each in its own VS Code
 *   npm run test:agents -- prompts   only the parts named
 *
 * Uses the installed VS Code (set VSCODE_PATH for another one) with a temporary profile, home folder and
 * workspace. The "clipboard" part replaces the text on the clipboard and puts the previous text back at the end.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sleep, waitFor } from './harness.mjs';
import { chooseInDialog, openSession, samePath } from './panel.mjs';
import { at, backToPanel, children, closePanel, closeTabs, runSuite, same, tabs, test, withClipboard } from './runner.mjs';

const prompt = (id, title, content, more = {}) => ({
    id, title, content, pinned: false, use_count: 0, titleSource: 'user', order: Number(id) * 2,
    last_used: '2026-05-20', created_at: '2026-05-20T00:00:00.000Z', meta: { totalVersions: 0 }, ...more
});
const version = (id, content, day, more = {}) => ({
    versionId: id, content, timestamp: Date.UTC(2026, 4, day), changeType: 'edit', ...more
});
const SECRET = 'Write to jane.doe@example.com today';
const SEED = [prompt('1', 'First', 'one'), prompt('2', 'Second', 'two'), prompt('3', 'Contact', SECRET)];
const VERSIONS = [version('v3', 'one', 3), version('v2', 'draft', 2, { milestone: { label: 'Release', createdAt: 1 } }), version('v1', 'idea', 1, { changeType: 'create' })];

const promptsFile = folder => path.join(folder, '.vscode/prompts.json');
const historyFile = (folder, id) => path.join(folder, `.vscode/.quickprompt/history/${id}.history.json`);
const clipboardFile = () => path.join(at.sandbox, 'home/.quickprompt/clipboard-history.json');
const write = (file, data) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
};
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const saved = id => read(promptsFile(at.folder)).find(p => p.id === id);
const savedVersions = () => read(historyFile(at.folder, '1')).versions;
const clip = (id, content) => ({ id, content, preview: content, timestamp: Date.now(), source: 'external', length: content.length });
const titles = async () => (await at.panel.rows()).filter(row => /First|Second|Contact|Agent|Other/.test(row.label)).map(row => row.label);

function seed(folder, prompts = SEED) {
    fs.rmSync(path.join(folder, '.vscode/.quickprompt'), { recursive: true, force: true });
    write(promptsFile(folder), prompts);
}
/** Prompt 1 with a current version, a milestone and an older version. */
function seedVersions(folder) {
    seed(folder, [prompt('1', 'First', 'one', { meta: { totalVersions: 3, latestVersionId: 'v3' } }), SEED[1]]);
    write(historyFile(folder, '1'), { promptId: '1', versions: VERSIONS, currentVersionId: 'v3' });
}
async function reset(prepare = seed) {
    await closeTabs();
    // The provider ignores file events for a moment after its own writes.
    await sleep(500);
    prepare(at.folder);
    await at.panel.toolbar('refresh');
    await same(titles, prepare === seed ? ['First', 'Second', 'Contact'] : ['First', 'Second'], 'the test prompts');
}
/** Label of the version row that contains a text. */
const versionRow = async text => (await children('First')).find(label => label.includes(text));
const historyRow = async () => (await children('First')).find(label => !label.includes('(Current)') && !label.includes('Release'));
async function type(text) {
    await at.window.key('a', { ctrl: true });
    await at.window.page.send('Input.insertText', { text });
}
/** The text of the open editor. */
const editorText = () => at.window.page.run(() =>
    [...document.querySelectorAll('.editor-instance .view-line')].map(line => line.textContent.replace(/\u00a0/g, ' ')).join('\n'));
async function openPrompt(title, id) {
    await at.panel.click(title);
    await waitFor(async () => (await tabs()).includes(`${id}.md`), 'the prompt editor');
    await sleep(500);
}

const parts = {
    async window() {
        const { window, panel } = at;
        await test('opens by itself for a session folder, without taking the focus', async () => {
            await same(titles, ['First', 'Second', 'Contact'], 'the prompts');
            assert.equal(await panel.focused(), undefined);
            assert.ok(samePath(await panel.run(doc => doc.getElementById('where').textContent), at.folder));
        });
        await test('shows changes made by an agent', async () => {
            await reset();
            write(promptsFile(at.folder), [...SEED, prompt('4', 'Agent prompt', 'four')]);
            await panel.waitForRow('Agent prompt');
        });
        await test('shows titles as text, never as HTML', async () => {
            write(promptsFile(at.folder), [prompt('1', '<img src=x onerror=alert(1)> & "co"', 'x')]);
            await panel.waitForRow('<img src=x onerror=alert(1)> & "co"');
            assert.equal(await panel.run(doc => doc.querySelectorAll('img').length), 0);
        });
        await test('collapses and shows a view again', async () => {
            await reset();
            const toggle = async () => {
                const position = await panel.locate(doc => doc.querySelector('[data-view="quickPromptView"] .name'));
                await window.mouse(position.x, position.y);
            };
            await toggle();
            await same(titles, [], 'the collapsed view');
            await toggle();
            await same(titles, ['First', 'Second', 'Contact'], 'the prompts');
        });
        await test('toolbar: select scope, MCP config, agent skill', async () => {
            await reset();
            await panel.toolbar('selectScope');
            await panel.toolbar('showMcpConfig');
            await same(tabs, ['QuickPrompt MCP Config'], 'the MCP config tab');
            await backToPanel();
            await panel.toolbar('generateSkill');
            await window.answer('Manually');
            await waitFor(async () => (await window.picks())?.some(label => /Claude/.test(label)), 'the agents');
            await window.key('Escape');
        });
        await test('use the tree and its menu with the keyboard only', async () => {
            await reset(seedVersions);
            await panel.openMenu('First');
            await window.key('Escape');
            await same(() => panel.focused(), 'First', 'the focus');
            await window.key('ArrowRight');
            await same(async () => (await children('First')).length, 3, 'the versions');
            await window.key('ArrowLeft');
            await same(async () => (await children('First')).length, 0, 'the collapsed prompt');
            await window.key('ArrowDown');
            await same(() => panel.focused(), 'Second', 'the focus');
            await window.key('F10', { shift: true });
            await waitFor(() => panel.run(doc => !doc.getElementById('menu').hidden), 'the menu');
            await same(() => panel.run(doc => doc.activeElement.textContent), 'Move Up', 'the active entry');
            await window.key('Escape');
            await same(() => panel.focused(), 'Second', 'the focus');
            await window.key('Enter');
            await same(tabs, ['2.md'], 'the opened prompt');
            await backToPanel();
        });
        await test('uses the chosen folder everywhere, then follows the session again', async () => {
            await reset();
            const other = path.join(at.sandbox, 'other');
            seed(other, [prompt('1', 'Other prompt', 'o')]);
            const change = async () => {
                const position = await panel.locate(doc => doc.getElementById('folder'));
                await window.mouse(position.x, position.y);
            };
            await change();
            await window.answer('Choose another folder');
            await chooseInDialog(window, other);
            await same(titles, ['Other prompt'], 'the prompts of the other folder');
            await panel.inline('Other prompt', 'togglePin');
            await waitFor(() => read(promptsFile(other))[0].pinned, 'the other file');
            await sleep(600);
            write(promptsFile(other), [prompt('1', 'Other, edited outside', 'o')]);
            await panel.waitForRow('Other, edited outside');
            await change();
            await window.answer('project');
            await same(titles, ['First', 'Second', 'Contact'], 'the prompts of the session');
            assert.ok(read(promptsFile(at.folder)).every(p => !p.pinned));
        });
        await test('saving a prompt after switching sessions keeps the text instead of losing it', async () => {
            await reset();
            const next = path.join(at.sandbox, 'next');
            seed(next, [prompt('1', 'Other session', 'n')]);
            await openPrompt('First', '1');
            await type('typed before the switch');
            await openSession(window, next);
            await backToPanel();
            await panel.waitForRow('Other session');
            assert.deepEqual(await tabs(), ['1.md'], 'the prompt is still open');
            const position = await window.page.run(name => {
                const r = [...document.querySelectorAll('.tab')].find(t => t.textContent.includes(name)).getBoundingClientRect();
                return { x: r.x + 30, y: r.y + r.height / 2 };
            }, '1.md');
            await window.mouse(position.x, position.y);
            await sleep(500);
            await window.key('s', { ctrl: true });
            await waitFor(async () => (await window.notifications()).some(text => /not loaded/.test(text)), 'the error message');
            assert.match(await editorText(), /typed before the switch/);
            assert.equal(read(promptsFile(next))[0].content, 'n');
            await openSession(window, at.folder);
            await backToPanel();
            await same(titles, ['First', 'Second', 'Contact'], 'the prompts of the session');
        });
        await test('stays closed after the user closed it, until it is opened again', async () => {
            await reset();
            await closePanel();
            write(promptsFile(at.folder), [prompt('1', 'Other title', 'one')]);
            await sleep(1500);
            assert.ok(!(await window.tabs()).includes(at.tab));
            await window.command('Open Quick Prompt Panel');
            await panel.attach();
            await panel.waitForRow('Other title');
        });
    },

    async prompts() {
        const { window, panel } = at;
        await test('add a prompt and write it in the editor', async () => {
            await reset();
            await panel.toolbar('addPrompt');
            await waitFor(async () => (await tabs()).length === 1, 'the prompt editor');
            await sleep(500);
            await type('Agent, check the tests. Then stop.');
            await window.key('s', { ctrl: true });
            await waitFor(() => read(promptsFile(at.folder)).some(p => p.content === 'Agent, check the tests. Then stop.'), 'the saved prompt');
            await backToPanel();
            await waitFor(async () => (await titles()).length === 4, 'the new row');
        });
        await test('command: add a prompt with a title', async () => {
            await reset();
            await window.command('Add Prompt (Custom Title)');
            await window.answer('Agent title');
            await window.answer('Agent text');
            await waitFor(() => read(promptsFile(at.folder)).some(p => p.title === 'Agent title' && p.content === 'Agent text'), 'the saved prompt');
            await panel.waitForRow('Agent title');
        });
        await test('click opens a prompt; saving it changes the file and adds a version', async () => {
            await reset();
            await openPrompt('First', '1');
            await type('changed');
            await window.key('s', { ctrl: true });
            await same(() => saved('1').content, 'changed', 'the content');
            await backToPanel();
            await panel.expand('First');
            await waitFor(() => versionRow('(Current)'), 'the version');
        });
        await test('command: save the selection of an open file as a prompt', async () => {
            await reset();
            await openPrompt('Contact', '3');
            await window.key('a', { ctrl: true });
            await window.command('Quick Add Prompt');
            await waitFor(() => read(promptsFile(at.folder)).filter(p => p.content === SECRET).length === 2, 'the new prompt');
            await backToPanel();
        });
        await test('menu: rename', async () => {
            await reset();
            await panel.choose('First', 'renamePrompt');
            await window.answer('First, renamed');
            await same(() => saved('1').title, 'First, renamed', 'the title');
            await panel.waitForRow('First, renamed');
        });
        await test('pin, and move with the menu', async () => {
            await reset();
            await panel.choose('Second', 'moveUp');
            await same(titles, ['Second', 'First', 'Contact'], 'the order');
            await panel.choose('Second', 'moveDown');
            await same(titles, ['First', 'Second', 'Contact'], 'the order');
            await panel.inline('Contact', 'togglePin');
            await same(titles, ['Contact', 'First', 'Second'], 'the order');
            await same(() => saved('3').pinned, true, 'the saved pin');
        });
        await test('delete asks first', async () => {
            await reset();
            await panel.inline('Second', 'deletePrompt');
            await window.confirm('Cancel');
            await sleep(400);
            assert.ok(saved('2'));
            await panel.inline('Second', 'deletePrompt');
            await window.confirm('Yes');
            await same(titles, ['First', 'Contact'], 'the prompts left');
            await same(() => read(promptsFile(at.folder)).map(p => p.id), ['1', '3'], 'the saved prompts');
        });
        await test('mask, unmask, and ignore or restore the warning', async () => {
            await reset();
            await panel.choose('Contact', 'maskPrompt');
            await waitFor(() => !saved('3').content.includes('jane.doe'), 'the masked address');
            await waitFor(async () => /Masked/.test((await panel.waitForRow('Contact')).title), 'the masked row');
            await panel.choose('Contact', 'unmaskPrompt');
            await same(() => saved('3').content, SECRET, 'the restored address');
            await waitFor(async () => /Maskable/.test((await panel.waitForRow('Contact')).title), 'the warning');
            await panel.choose('Contact', 'ignorePromptWarning');
            await same(() => saved('3').ignorePrivacyWarning, true, 'the saved choice');
            await waitFor(async () => !/Maskable/.test((await panel.waitForRow('Contact')).title), 'no warning');
            await panel.choose('Contact', 'restorePromptWarning');
            await same(() => saved('3').ignorePrivacyWarning, false, 'the saved choice');
        });
    },

    async versions() {
        const { window, panel } = at;
        const open = async () => {
            await reset(seedVersions);
            await panel.expand('First');
            await same(async () => (await children('First')).length, 3, 'the versions');
        };
        await test('click compares an older version with the current one', async () => {
            await open();
            await panel.click(await versionRow('Release'));
            await waitFor(() => window.page.run(() => !!document.querySelector('.monaco-diff-editor')), 'the comparison');
            await backToPanel();
            await panel.choose(await historyRow(), 'showVersionDiff');
            await waitFor(async () => (await editorText()).includes('idea'), 'the second comparison');
            await backToPanel();
        });
        await test('apply a version, then save it', async () => {
            await open();
            await panel.choose(await versionRow('Release'), 'applyVersion');
            await waitFor(async () => (await editorText()).includes('draft'), 'the older text');
            assert.equal(saved('1').content, 'one');
            assert.deepEqual(await tabs(), ['1.md']);
            await window.key('s', { ctrl: true });
            await same(() => saved('1').content, 'draft', 'the saved text');
            assert.deepEqual(savedVersions().map(v => v.content), ['draft', 'one', 'draft', 'idea']);
            await backToPanel();
        });
        await test('milestones: tag, rename, remove', async () => {
            await open();
            await panel.inline(await versionRow('(Current)'), 'tagMilestone');
            await window.answer('Second release');
            await same(() => savedVersions()[0].milestone?.label, 'Second release', 'the milestone');
            await panel.choose(await versionRow('Release ('), 'renameMilestone');
            await window.answer('Beta');
            await same(() => savedVersions()[1].milestone?.label, 'Beta', 'the new label');
            await panel.choose(await waitFor(() => versionRow('Beta'), 'the renamed row'), 'removeMilestone');
            await window.confirm('Remove');
            await same(() => savedVersions()[1].milestone, undefined, 'no milestone');
        });
        await test('delete a version', async () => {
            await open();
            await panel.choose(await historyRow(), 'deleteVersion');
            await window.confirm('Delete');
            await same(() => savedVersions().map(v => v.versionId), ['v3', 'v2'], 'the versions left');
            await same(async () => (await children('First')).length, 2, 'the rows left');
        });
    },

    /** Short texts, so that the clipboard history of your own VS Code does not record them. */
    async clipboard() {
        const { window, panel } = at;
        const history = () => read(clipboardFile()).map(item => item.content);
        await withClipboard(async (clipboard, copy) => {
            await test('copy a prompt and count its use', async () => {
                await reset();
                await panel.inline('Second', 'insert');
                await same(clipboard, 'two', 'the copied text');
                await same(() => saved('2').use_count, 1, 'the use count');
            });
            await test('search and copy a prompt', async () => {
                await reset();
                await panel.toolbar('search');
                await window.answer('First');
                await same(clipboard, 'one', 'the copied text');
            });
            await test('copy an older version', async () => {
                await reset(seedVersions);
                await panel.expand('First');
                await panel.inline(await versionRow('Release'), 'copyVersionContent');
                await same(clipboard, 'draft', 'the copied text');
            });
            await test('insert a prompt, a version and a clipboard entry into the chat, keeping what was typed', async () => {
                await reset(seedVersions);
                write(clipboardFile(), [clip('c', 'clip a')]);
                await panel.toolbar('refreshClipboard');
                await panel.waitForRow('clip a');
                await panel.expand('First');
                const input = await window.page.run(() => {
                    const r = document.querySelector('.chat-editor-container .monaco-editor').getBoundingClientRect();
                    return { x: r.x + 20, y: r.y + 10 };
                });
                await window.mouse(input.x, input.y);
                await window.page.send('Input.insertText', { text: 'My draft. ' });
                let typed = 'My draft. ';
                for (const [label, text] of [['Second', 'two'], [await versionRow('Release'), 'draft'], ['clip a', 'clip a']]) {
                    await panel.choose(label, 'insertIntoChat');
                    typed += text;
                    await same(() => window.page.run(() => document.querySelector('.chat-editor-container .view-lines').textContent.replace(/\u00a0/g, ' ')),
                        typed, 'the text of the chat input');
                }
                await same(() => saved('2').use_count, 1, 'the use count');
            });
            await test('history: shows what another window saved; copy, view, pin, remove', async () => {
                await reset();
                await copy('x');
                write(clipboardFile(), ['clip a', 'clip b', 'clip c'].map((text, i) => clip(`c${i}`, text)));
                await panel.toolbar('refreshClipboard');
                await panel.waitForRow('clip c');
                await panel.click('clip b');
                await same(clipboard, 'clip b', 'the copied text');
                await panel.inline('clip a', 'copyClipboardItem');
                await same(clipboard, 'clip a', 'the copied text');
                await panel.choose('clip a', 'viewClipboardItem');
                await waitFor(async () => (await editorText()).includes('clip a'), 'the full text');
                await backToPanel();
                await panel.inline('clip a', 'removeClipboardItem');
                await same(history, ['clip b', 'clip c'], 'the history left');
                await panel.waitForNoRow('clip a');
                await panel.inline('clip b', 'pinClipboardItem');
                await waitFor(() => read(promptsFile(at.folder)).some(p => p.content === 'clip b'), 'the pinned prompt');
                await same(history, ['clip c'], 'the history left');
            });
            await test('clear the history after confirming', async () => {
                await panel.toolbar('clearClipboardHistory');
                await window.confirm('Yes');
                await same(history, [], 'an empty history');
                await waitFor(() => panel.run(doc => /No entries/.test(doc.querySelector('[data-view="clipboardHistoryView"]').textContent)), 'the note');
            });
        });
    }
};

await runSuite({
    file: fileURLToPath(import.meta.url),
    prefix: 'quickPrompt.',
    tab: 'Quick Prompt',
    exempt: [],
    parts,
    start: () => seed(at.folder),
    sidebar: {
        viewsTitle: 'Quick Prompt',
        prepare() {
            seedVersions(at.folder);
            write(promptsFile(at.folder), [...read(promptsFile(at.folder)), SEED[2],
                prompt('4', 'Ignored', SECRET, { ignorePrivacyWarning: true }),
                prompt('5', 'Masked', 'Write to [EMAIL-1]', { privacyMeta: { maskedAt: 1, types: ['EMAIL'] } })]);
            write(clipboardFile(), [clip('c', 'clip a')]);
        },
        async read(tree) {
            await tree.expand('First');
            const ago = day => `${Math.floor((Date.now() - Date.UTC(2026, 4, day)) / 86400000)} days ago`;
            const versions = [`${ago(3)} (Current)`, `📌 Release (${ago(2)})`, ago(1)];
            const result = {};
            for (const label of ['First', 'Second', 'Contact', 'Ignored', 'Masked', 'clip a', ...versions]) {
                const menu = result[label] = await tree.menu(label);
                // The chat is only offered in the Agents Window: this entry and the line below it.
                const chat = menu.indexOf('Insert into Chat');
                if (chat >= 0) menu.splice(chat, 2);
            }
            return result;
        }
    }
});

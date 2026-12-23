import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { PromptManager } from '../../core/PromptManager';
import { VersionManager } from '../../core/VersionManager';
import { PromptProvider } from '../../promptProvider';
import { VersionHistoryService } from '../../services/VersionHistoryService';
import { PromptTools } from '../../../mcp-server/src/tools/promptTools';

const good = { id: '001', title: 'Good', content: 'Body' };
const v1 = { versionId: 'v1', content: 'first', timestamp: 1, changeType: 'create' };
const v2 = { versionId: 'v2', content: 'second', timestamp: 2, changeType: 'edit' };

describe('damaged data files', () => {
    let root: string;
    let promptsFile: string;
    let historyFile: string;

    const write = (file: string, data: unknown) =>
        fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
    const backups = (file: string) => fs.readdirSync(path.dirname(file))
        .filter(name => name.startsWith(`${path.basename(file)}.backup.`))
        .map(name => fs.readFileSync(path.join(path.dirname(file), name), 'utf8'));
    const makeContext = () => {
        const context = new (vscode as any).ExtensionContext();
        context.workspaceState = { get: (_: string, fallback?: unknown) => fallback, update: async () => undefined, keys: () => [] };
        return context;
    };

    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'qp-recovery-'));
        promptsFile = path.join(root, '.vscode', 'prompts.json');
        historyFile = path.join(root, '.vscode', '.quickprompt', 'history', '001.history.json');
        fs.mkdirSync(path.dirname(historyFile), { recursive: true });
        (vscode.workspace as any).workspaceFolders = [{ name: 'Test', uri: vscode.Uri.file(root) }];
        jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
        jest.restoreAllMocks();
        (vscode.workspace as any).workspaceFolders = undefined;
        fs.rmSync(root, { recursive: true, force: true });
    });

    describe('prompts.json', () => {
        const damaged = [null, 'oops', 7, [], { id: '002', content: 'Line one\nLine two' }, { id: '003', title: 'Only title' }, good];

        it('list_prompts returns every usable entry', async () => {
            write(promptsFile, damaged);
            const binding = { id: 'w', name: 'Test', uri: 'file:///test', rootPath: root, promptManager: new PromptManager(root), versionManager: new VersionManager(root) } as any;
            const result = await new PromptTools(() => binding, () => [binding]).listPrompts();

            const text = JSON.stringify(result);
            expect(text).toContain('Line one');
            expect(text).toContain('Only title');
            expect(text).toContain('Good');
        });

        it('keeps one copy of the original across repeated loads and a save', () => {
            write(promptsFile, damaged);
            const manager = new PromptManager(root);
            manager.loadPrompts();
            manager.loadPrompts();
            manager.editPrompt('001', { title: 'Renamed' });

            expect(backups(promptsFile)).toEqual([JSON.stringify(damaged)]);
            expect(manager.getPrompts().map(p => p.id)).toEqual(['002', '003', '001']);
        });

        it('the editor loads the same entries and backs up before saving', async () => {
            write(promptsFile, damaged);
            const context = makeContext();
            const provider = new PromptProvider(context, new VersionHistoryService(context));
            await provider.refresh();

            expect(provider.getPrompts().map(p => p.title)).toEqual(['Line one', 'Only title', 'Good']);
            await provider.incrementUseCount(provider.getPrompts()[0].id);
            expect(backups(promptsFile)).toEqual([JSON.stringify(damaged)]);
        });

        it('does not overwrite the original when no backup can be made', () => {
            write(promptsFile, damaged);
            const manager = new PromptManager(root);
            // A folder in the place of the backup makes the copy fail.
            const stamp = Math.trunc(fs.statSync(promptsFile).mtimeMs);
            fs.renameSync(promptsFile, `${promptsFile}.tmp`);
            fs.mkdirSync(promptsFile);
            expect(() => manager.createPrompt('New', 'New')).toThrow();
            fs.rmdirSync(promptsFile);
            fs.renameSync(`${promptsFile}.tmp`, promptsFile);
            expect(Math.trunc(fs.statSync(promptsFile).mtimeMs)).toBe(stamp);
            expect(fs.readFileSync(promptsFile, 'utf8')).toBe(JSON.stringify(damaged));
        });

        it('makes no backup when nothing is lost', () => {
            write(promptsFile, [good, { id: '003', title: 'Only title' }]);
            new PromptManager(root).loadPrompts();
            expect(backups(promptsFile)).toEqual([]);
        });
    });

    // The same rules must hold for the MCP server and for the editor.
    const stores = {
        'MCP VersionManager': () => {
            const m = new VersionManager(root);
            return {
                load: async () => m.loadHistory('001'),
                create: async (content: string) => m.createVersion('001', { content, changeType: 'edit' }),
                remove: async () => m.deleteHistory('001'),
            };
        },
        'editor VersionHistoryService': () => {
            const s = new VersionHistoryService(makeContext());
            return {
                load: () => s.loadHistory('001'),
                create: (content: string) => s.createVersion('001', { content, changeType: 'edit' }),
                remove: () => s.deleteHistory('001'),
            };
        },
    };

    describe.each(Object.entries(stores))('version history: %s', (_name, open) => {
        it('moves a lost currentVersionId to the newest usable version and keeps the original', async () => {
            const original = { promptId: '001', currentVersionId: 'v3', versions: [{ versionId: 'v3' }, null, v2, v1] };
            write(historyFile, original);
            const store = open();

            expect(await store.load()).toMatchObject({ currentVersionId: 'v2', versions: [v2, v1] });
            await store.create('third');

            const saved = JSON.parse(fs.readFileSync(historyFile, 'utf8'));
            expect(saved.versions.map((v: any) => v.content)).toEqual(['third', 'second', 'first']);
            expect(saved.currentVersionId).toBe(saved.versions[0].versionId);
            expect(backups(historyFile)).toEqual([JSON.stringify(original)]);
        });

        it.each([['invalid JSON', '{not json'], ['a wrong shape', '[1,2]']])('keeps the original of %s before starting over', async (_label, raw) => {
            write(historyFile, raw);
            const store = open();
            expect((await store.load()).versions).toEqual([]);
            await store.create('new');
            expect(backups(historyFile)).toEqual([raw]);
        });

        it('deleting the history also deletes its backups', async () => {
            write(historyFile, '{not json');
            const store = open();
            await store.load();
            await store.remove();
            expect(fs.readdirSync(path.dirname(historyFile))).toEqual([]);
        });
    });
});

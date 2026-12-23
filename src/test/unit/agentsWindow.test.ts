import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as vscode from 'vscode';
import { isAgentsWindow, registerAgentsCommands } from '../../agentsWindow';
import { PromptManager } from '../../core/PromptManager';
import { VersionManager } from '../../core/VersionManager';
import { withWorkspaceWrite, WorkspaceConflict } from '../../core/workspaceWrite';
import { VersionHistoryService } from '../../services/VersionHistoryService';
import { PromptProvider } from '../../promptProvider';

describe('Quick Prompt in Agents Window', () => {
    let root: string;
    let other: string;
    let context: vscode.ExtensionContext;
    const pick = vscode.window.showQuickPick as jest.Mock;
    const input = vscode.window.showInputBox as jest.Mock;
    const run = (name: string) => {
        const command = (vscode.commands.registerCommand as jest.Mock).mock.calls
            .find(([id]) => id === 'quickPrompt.' + name);
        return command![1]();
    };

    beforeEach(() => {
        jest.clearAllMocks();
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'qp-agent-'));
        other = path.join(root, 'other');
        fs.mkdirSync(other);
        (vscode.workspace as any).workspaceFolders = [other, root].map(p => ({
            name: 'same', uri: vscode.Uri.file(p)
        }));
        context = new (vscode as any).ExtensionContext();
        registerAgentsCommands(context);
        pick.mockImplementation(items => Promise.resolve(items[0]));
    });

    afterEach(() => {
        delete (vscode.workspace as any).isAgentManaged;
        (vscode.workspace as any).workspaceFolders = undefined;
        fs.rmSync(root, { recursive: true, force: true });
        jest.restoreAllMocks();
    });

    it('keeps the normal editor path on older and non-agent hosts', () => {
        expect(isAgentsWindow()).toBe(false);
        (vscode.workspace as any).isAgentManaged = false;
        expect(isAgentsWindow()).toBe(false);
        (vscode.workspace as any).isAgentManaged = true;
        expect(isAgentsWindow()).toBe(true);
    });

    it('adds in the explicitly chosen worktree and copies a historical version without tree items', async () => {
        pick.mockImplementationOnce(items => Promise.resolve(items[1]));
        input.mockResolvedValueOnce('Review').mockResolvedValueOnce('Before');
        await run('addPromptWithTitle');
        const manager = new PromptManager(root);
        const [prompt] = manager.getPrompts();
        expect(prompt.meta?.totalVersions).toBe(1);
        expect(fs.existsSync(path.join(other, '.vscode'))).toBe(false);
        manager.editPrompt(prompt.id, { content: 'After' });
        new VersionManager(root).createVersion(prompt.id, { content: 'After', changeType: 'edit' });
        pick.mockImplementationOnce(items => Promise.resolve(items[1]));
        await run('search');
        expect(vscode.env.clipboard.writeText).toHaveBeenLastCalledWith('After');
        pick.mockImplementationOnce(items => Promise.resolve(items[1]))
            .mockImplementationOnce(items => Promise.resolve(items[0]))
            .mockImplementationOnce(items => Promise.resolve(items[1]));
        await run('copyVersionContent');
        expect(vscode.env.clipboard.writeText).toHaveBeenLastCalledWith('Before');
    });

    it('generates a title from the reviewed content in auto-title mode', async () => {
        input.mockResolvedValueOnce('Review this change');
        await run('addPrompt');
        expect(input).toHaveBeenCalledTimes(1);
        expect(new PromptManager(other).getPrompts()[0].title).toBe('Review this change');
    });

    it('reads clipboard history only on demand and respects the disabled setting', async () => {
        jest.spyOn(require('os'), 'homedir').mockReturnValue(root);
        fs.mkdirSync(path.join(root, '.quickprompt'));
        fs.writeFileSync(path.join(root, '.quickprompt', 'clipboard-history.json'),
            JSON.stringify([{ timestamp: 1, content: 'from editor' }]));
        await run('copyClipboardItem');
        expect(vscode.env.clipboard.writeText).toHaveBeenCalledWith('from editor');
        expect(pick.mock.calls[0][0][0].label).not.toContain('from editor');
        jest.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({ get: () => false } as any);
        await run('copyClipboardItem');
        expect(vscode.env.clipboard.writeText).toHaveBeenCalledTimes(1);
    });

    it('cancels without any global fallback or implicit clipboard access', async () => {
        (vscode.workspace as any).workspaceFolders = undefined;
        pick.mockResolvedValueOnce(undefined);
        await run('addPrompt');
        expect(input).not.toHaveBeenCalled();
        expect(vscode.env.clipboard.readText).not.toHaveBeenCalled();
    });

    it('never copies a sensitive value after dismissing the warning', async () => {
        new PromptManager(other).createPrompt('Test', 'private@example.com');
        await run('search');
        expect(vscode.window.showWarningMessage).toHaveBeenCalled();
        expect(vscode.env.clipboard.writeText).not.toHaveBeenCalled();
    });

    it('offers masking before saving and never puts the original into history', async () => {
        input.mockResolvedValueOnce('Test').mockResolvedValueOnce('private@example.com');
        (vscode.window.showWarningMessage as jest.Mock).mockImplementationOnce((_m, _o, masked) => masked);
        await run('addPromptWithTitle');
        const [saved] = new PromptManager(other).getPrompts();
        expect(saved.content).toMatch(/EMAIL/);
        expect(JSON.stringify(new VersionManager(other).loadHistory(saved.id))).not.toContain('private@');
    });

    it('leaves other folders byte-for-byte intact during editor saves', async () => {
        const editor = new PromptProvider(context);
        const file = path.join(other, '.vscode', 'prompts.json');
        fs.mkdirSync(path.dirname(file));
        const raw = JSON.stringify([{ id: '001', title: 'A', content: 'x' }]);
        fs.writeFileSync(file, raw);
        new PromptManager(root).createPrompt('B', 'y');
        await editor.refresh();
        await editor.updatePromptTitle(editor.getPrompts().find(p => p.title === 'B')!.id, 'changed');
        expect(fs.readFileSync(file, 'utf8')).toEqual(raw);
    });

    it('refuses a stale editor save and preserves the other writer’s version', async () => {
        const editor = new PromptProvider(context);
        const manager = new PromptManager(root);
        const p = manager.createPrompt('a', 'before');
        await editor.refresh();
        const id = editor.getPrompts()[0].id;
        manager.editPrompt(p.id, { content: 'after' });
        new VersionManager(root).createVersion(p.id, { content: 'after', changeType: 'edit' });
        await expect(editor.updatePromptContent(id, 'stale')).rejects.toThrow(WorkspaceConflict);
        expect(new PromptManager(root).getPrompt(p.id)?.content).toBe('after');
        expect(new VersionManager(root).listVersions(p.id).versions.map(v => v.content)).toEqual(['after']);
    });

    it('rejects a competing history save and releases the writer after an error', async () => {
        const location = path.join(other, '.vscode');
        await expect(withWorkspaceWrite(location, async () => {
            await expect(withWorkspaceWrite(location, () => undefined)).rejects.toThrow(WorkspaceConflict);
            throw new Error('interrupted');
        })).rejects.toThrow('interrupted');
        const history = new VersionHistoryService(context);
        const stale = await history.loadHistory('001');
        await history.createVersion('001', { content: 'first', changeType: 'create' });
        await expect(history.saveHistory(stale)).rejects.toThrow(WorkspaceConflict);
        expect((await history.getCurrentVersion('001'))?.content).toBe('first');
    });
});

import * as vscode from 'vscode';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs';
import { PromptManager } from './core/PromptManager';
import { VersionManager } from './core/VersionManager';
import { WorkspaceConflict, withWorkspaceWrite } from './core/workspaceWrite';
import { MaskingEngine } from './privacy/maskingEngine';
import { PatternEngine } from './privacy/masking/patternEngine';
import { generateAutoTitle } from './utils/promptUtils';
import { createVersionedPrompt } from './core/versionedPrompt';
import { I18n } from './i18n';

const message = I18n.getMessage.bind(I18n);

export function isAgentsWindow(): boolean {
    // Optional on older versions of VS Code (minimum supported editor is 1.79).
    return (vscode.workspace as typeof vscode.workspace & { isAgentManaged?: boolean }).isAgentManaged === true;
}

async function chooseRoot(): Promise<string | undefined> {
    // The host workspace can outlive the selected session. Never infer its worktree.
    const folders = (vscode.workspace.workspaceFolders ?? []).filter(f => f.uri.scheme === 'file');
    const choice = await vscode.window.showQuickPick([
        ...folders.map(f => ({ label: f.name, description: f.uri.fsPath, folder: f.uri })),
        { label: message('agents.browse'), description: '', folder: undefined }
    ], { placeHolder: message('agents.scope'), matchOnDescription: true });
    if (!choice) { return; }
    const uri = choice.folder ?? (await vscode.window.showOpenDialog({
        canSelectFiles: false, canSelectFolders: true, canSelectMany: false
    }))?.[0];
    if (uri?.scheme === 'file') { return uri.fsPath; }
    if (uri) { void vscode.window.showWarningMessage(message('agents.local')); }
}

async function reviewed(text: string): Promise<string | undefined> {
    const result = await MaskingEngine.getInstance().maskText(text, { silent: true });
    if (!result.tokens.length && !PatternEngine.detect(text)) { return text; }
    const raw = message('agents.raw');
    const masked = message('agents.masked');
    const choice = await vscode.window.showWarningMessage(message('agents.warning'), { modal: true },
        ...(result.tokens.length ? [masked, raw] : [raw]));
    if (choice === masked) { return result.maskedText; }
    if (choice === raw) { return text; }
}

async function copy(content: string): Promise<void> {
    const text = await reviewed(content);
    if (text === undefined) { return; }
    await vscode.env.clipboard.writeText(text);
    void vscode.window.showInformationMessage(message('agents.paste'));
}

async function add(root: string, autoTitle: boolean): Promise<void> {
    let title: string | undefined;
    if (!autoTitle) {
        const input = await vscode.window.showInputBox({
            title: root, prompt: message('input.addPromptWithTitleTitlePrompt')
        });
        if (!input?.trim()) { return; }
        title = await reviewed(input.trim());
        if (!title) { return; }
    }
    const content = await vscode.window.showInputBox({
        title: root, prompt: message('input.addPromptWithTitleContentPrompt')
    });
    if (!content?.trim()) { return; }
    const safeContent = await reviewed(content);
    if (!safeContent) { return; }
    const safeTitle = title ?? (PatternEngine.detect(safeContent)
        ? message('agents.sensitive') : generateAutoTitle(safeContent));
    await withWorkspaceWrite(path.join(root, '.vscode'), () =>
        createVersionedPrompt(new PromptManager(root), new VersionManager(root), safeTitle, safeContent));
    void vscode.window.showInformationMessage(message('message.promptAdded', safeTitle));
}

async function search(root: string, history: boolean): Promise<void> {
    const prompts = new PromptManager(root).getPrompts();
    if (!prompts.length) {
        void vscode.window.showInformationMessage(message('agents.empty'));
        return;
    }
    const selected = await vscode.window.showQuickPick(prompts.map(prompt => ({
        label: PatternEngine.detect(prompt.title) ? message('agents.sensitive') : prompt.title,
        description: prompt.id, prompt
    })), { title: root, placeHolder: message('message.searchPlaceholder') });
    if (!selected) { return; }
    if (!history) { return copy(selected.prompt.content); }
    if (selected.prompt.privacyMeta || PatternEngine.hasMaskedTokens(selected.prompt.content)) {
        void vscode.window.showWarningMessage(message('agents.protected'));
        return;
    }
    const { versions } = new VersionManager(root).listVersions(selected.prompt.id);
    if (!versions.length) {
        void vscode.window.showInformationMessage(message('agents.empty'));
        return;
    }
    const item = await vscode.window.showQuickPick(versions.map(version => ({
        label: new Date(version.timestamp).toLocaleString(),
        description: version.versionId, version
    })), { title: root, placeHolder: message('agents.version') });
    if (item) { await copy(item.version.content); }
}

// Read on demand. Do not start a second global clipboard poller or history writer.
async function clipboard(): Promise<void> {
    if (!vscode.workspace.getConfiguration('quickPrompt.clipboardHistory').get('enabled', true)) {
        void vscode.window.showInformationMessage(message('agents.disabled'));
        return;
    }
    const file = path.join(os.homedir(), '.quickprompt', 'clipboard-history.json');
    const items: unknown = fs.existsSync(file) ? JSON.parse(await fs.promises.readFile(file, 'utf8')) : [];
    if (!Array.isArray(items) || !items.length) {
        void vscode.window.showInformationMessage(message('agents.empty'));
        return;
    }
    const selected = await vscode.window.showQuickPick(items.map((item, index) => ({
        label: '#' + (index + 1), description: new Date(item.timestamp).toLocaleString(), item
    })), { placeHolder: message('agents.clipboard') });
    if (selected && typeof selected.item.content === 'string') { await copy(selected.item.content); }
}

export function registerAgentsCommands(context: vscode.ExtensionContext): void {
    MaskingEngine.getInstance(context);
    const handlers = {
        search: (root: string) => search(root, false),
        addPrompt: (root: string) => add(root, true),
        addPromptWithTitle: (root: string) => add(root, false),
        copyVersionContent: (root: string) => search(root, true),
        copyClipboardItem: clipboard
    };
    for (const [name, handler] of Object.entries(handlers)) {
        context.subscriptions.push(vscode.commands.registerCommand('quickPrompt.' + name, async () => {
            try {
                if (handler === clipboard) { return await clipboard(); }
                const root = await chooseRoot();
                if (root) { await handler(root); }
            } catch (error) {
                void vscode.window.showErrorMessage(error instanceof WorkspaceConflict
                    ? error.message : message('agents.failure'));
            }
        }));
    }
}

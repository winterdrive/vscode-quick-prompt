import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ActivityBar, EditorView, InputBox, TextEditor, VSBrowser, Workbench } from 'vscode-extension-tester';
import { By, Key, WebElement } from 'selenium-webdriver';
import { expect } from 'chai';

/**
 * Everyday actions on prompts, versions and the clipboard history, checked by their result on
 * disk, in the tree and on the clipboard. Run it with "npm run test:ui": it needs the temporary
 * home folder of run-ui-tests.cjs.
 */
type Prompt = {
    id: string; title: string; content: string; pinned: boolean; order?: number; use_count: number;
    ignorePrivacyWarning?: boolean;
};

const driver = () => VSBrowser.instance.driver;
const home = process.env.QUICK_PROMPT_UI_HOME ?? '';
let root = '';
const promptsFile = () => path.join(root, '.vscode', 'prompts.json');
const historyFile = (id: string) => path.join(root, '.vscode', '.quickprompt', 'history', `${id}.history.json`);

const prompt = (id: string, title: string, content: string, order: number): Prompt & Record<string, unknown> => ({
    id, title, content, order, pinned: false, use_count: 0, titleSource: 'user',
    last_used: '2026-05-20', created_at: `2026-05-20T00:00:0${order}.000Z`,
    meta: { totalVersions: 0, latestVersionId: '' }, ignorePrivacyWarning: false,
});
const seed = () => [
    prompt('1', 'First Prompt', 'first content', 0),
    prompt('2', 'Second Prompt', 'second content', 1),
    prompt('3', 'Contact Prompt', 'Write to jane.doe@example.com today', 2),
];

function readPrompts(): Prompt[] {
    try { return JSON.parse(fs.readFileSync(promptsFile(), 'utf8')) as Prompt[]; } catch { return []; }
}
const saved = (id: string) => readPrompts().find(p => p.id === id);

async function waitFor(predicate: () => boolean | Promise<boolean>, message: string, timeout = 12_000): Promise<void> {
    await driver().wait(async () => {
        try { return await predicate(); } catch { return false; }
    }, timeout, message);
}

function readClipboard(): string {
    const [command, ...args] = process.platform === 'win32'
        ? ['powershell', '-NoProfile', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Clipboard -Raw']
        : process.platform === 'darwin' ? ['pbpaste'] : ['xclip', '-selection', 'clipboard', '-o'];
    return execFileSync(command, args, { encoding: 'utf8' }).replace(/\r\n/g, '\n').trim();
}

/** Texts of the tree rows, top to bottom (prompts first, then the clipboard history). */
async function rowTexts(): Promise<string[]> {
    return driver().executeScript(`
        return Array.from(document.querySelectorAll('.sidebar .monaco-list')).flatMap(list =>
            Array.from(list.querySelectorAll('.monaco-list-row'))
                .sort((a, b) => Number(a.dataset.index) - Number(b.dataset.index))
                .map(row => (row.textContent || '').replace(/\\s+/g, ' ').trim()));
    `);
}

async function findRow(text: string): Promise<WebElement> {
    return await driver().wait(() => driver().executeScript(`
        return Array.from(document.querySelectorAll('.sidebar .monaco-list-row'))
            .find(row => (row.textContent || '').includes(arguments[0])) || null;
    `, text), 10_000, `Row "${text}" not found`) as WebElement;
}

async function clickInline(rowText: string, title: string): Promise<void> {
    await waitFor(async () => {
        const row = await findRow(rowText);
        await driver().actions().move({ origin: row }).perform();
        for (const action of await row.findElements(By.css('.actions .action-label'))) {
            if ((await action.getAttribute('aria-label') ?? '').startsWith(title) && await action.isDisplayed()) {
                await action.click();
                return true;
            }
        }
        return false;
    }, `Inline action "${title}" not found on "${rowText}"`);
}

async function runMenu(rowText: string, title: string): Promise<void> {
    await driver().actions().contextClick(await findRow(rowText)).perform();
    let entry: WebElement | undefined;
    await waitFor(async () => {
        for (const label of await driver().findElements(By.css('.monaco-menu-container .action-item:not(.separator) .action-label'))) {
            if ((await label.getText()).trim() === title) { entry = label; return true; }
        }
        return false;
    }, `Menu entry "${title}" not found on "${rowText}"`);
    await driver().sleep(200);
    await entry!.click();
}

async function answerInput(text: string): Promise<void> {
    const input = await InputBox.create();
    await input.setText(text);
    await input.confirm();
}

/** Presses the confirming or the cancelling button of a modal dialog. */
async function answerDialog(confirm: boolean): Promise<void> {
    await waitFor(async () => {
        for (const button of await driver().findElements(By.css('.monaco-dialog-box .dialog-buttons .monaco-button'))) {
            const text = (await button.getText()).trim();
            if (text && (text === 'Cancel') !== confirm) { await button.click(); return true; }
        }
        return false;
    }, 'Confirmation dialog did not appear');
}

async function expandRow(text: string): Promise<void> {
    await waitFor(async () => {
        const row = await findRow(text);
        if (await row.getAttribute('aria-expanded') === 'true') { return true; }
        await (await row.findElement(By.css('.monaco-tl-twistie'))).click();
        await driver().sleep(400);
        return await (await findRow(text)).getAttribute('aria-expanded') === 'true';
    }, `"${text}" did not expand`);
}

async function editPrompt(rowText: string, id: string, content: string): Promise<void> {
    await (await findRow(rowText)).click();
    await waitFor(async () => await (await new EditorView().getActiveTab())?.getTitle() === `${id}.md`, `${id}.md did not open`);
    const editor = new TextEditor();
    await editor.setText(content);
    await editor.save();
    await waitFor(() => saved(id)?.content === content, 'The edit was not saved');
}

describe('Quick Prompt - actions and their results', function () {
    this.timeout(120_000);

    before(async function () {
        expect(home, 'Run this suite with "npm run test:ui", which protects your clipboard history').to.not.equal('');
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'quick-prompt-ui-actions-'));
        fs.mkdirSync(path.join(root, '.vscode'), { recursive: true });
        fs.writeFileSync(promptsFile(), JSON.stringify(seed(), null, 2));
        await VSBrowser.instance.waitForWorkbench();
        await VSBrowser.instance.openResources(root);
        // Opening the folder reloads the window, which stays empty for a while.
        await waitFor(async () => (await driver().findElement(By.css('.monaco-workbench'))).isDisplayed(), 'The workbench did not appear', 30_000);
        await driver().sleep(2_000);
        await driver().executeScript(`document.querySelectorAll('.onboarding-a-overlay').forEach(el => el.remove())`);
        await waitFor(async () => {
            const control = await new ActivityBar().getViewControl('Quick Prompt');
            await control?.openView();
            return !!control;
        }, 'Quick Prompt icon not found', 30_000);
        await findRow('First Prompt');
    });

    beforeEach(async function () {
        await driver().actions().sendKeys(Key.ESCAPE).perform();
        await new EditorView().closeAllEditors();
        fs.rmSync(path.dirname(historyFile('x')), { recursive: true, force: true });
        fs.writeFileSync(promptsFile(), JSON.stringify(seed(), null, 2));
        await new Workbench().executeCommand('Refresh Prompts');
        await waitFor(async () => {
            const rows = await rowTexts();
            return ['First Prompt', 'Second Prompt', 'Contact Prompt'].every(t => rows.some(r => r.includes(t)));
        }, 'Seeded prompts are not shown');
    });

    after(async function () {
        await new EditorView().closeAllEditors().catch(() => undefined);
        try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* still open in VS Code */ }
    });

    it('Copy Prompt puts the content on the clipboard and counts the use', async function () {
        await clickInline('Second Prompt', 'Copy Prompt');
        await waitFor(() => readClipboard() === 'second content', 'Prompt was not copied');
        await waitFor(() => saved('2')?.use_count === 1, 'Use was not counted');
    });

    it('Rename Prompt changes the title only', async function () {
        await runMenu('First Prompt', 'Rename Prompt');
        await answerInput('Renamed Prompt');
        await waitFor(() => saved('1')?.title === 'Renamed Prompt', 'Title was not saved');
        await findRow('Renamed Prompt');
        expect(saved('1')!.content).to.equal('first content');
    });

    it('Delete Prompt asks first, and removes only that prompt', async function () {
        await clickInline('Second Prompt', 'Delete Prompt');
        await answerDialog(false);
        await driver().sleep(800);
        expect(saved('2'), 'Cancel deleted the prompt').to.not.equal(undefined);

        await clickInline('Second Prompt', 'Delete Prompt');
        await answerDialog(true);
        await waitFor(() => readPrompts().map(p => p.id).sort().join() === '1,3', 'Prompt was not deleted');
    });

    it('Pin moves a prompt to the top, and Move Down reorders', async function () {
        const order = async () => (await rowTexts()).map(t => /(First|Second|Contact) Prompt/.exec(t)?.[1]).filter(Boolean).join();
        await clickInline('Contact Prompt', 'Pin/Unpin Prompt');
        await waitFor(() => saved('3')?.pinned === true, 'Pin was not saved');
        await waitFor(async () => (await order()).startsWith('Contact'), 'Pinned prompt is not on top');
        const before = await order();
        const second = before.split(',')[1];
        await runMenu(`${second} Prompt`, 'Move Down');
        await waitFor(async () => (await order()) !== before && (await order()).endsWith(second!), 'Prompt was not moved');
    });

    it('Apply Version brings back earlier content, and the milestone label is kept', async function () {
        await editPrompt('First Prompt', '1', 'content A');
        await editPrompt('First Prompt', '1', 'content B');
        await new EditorView().closeAllEditors();

        await expandRow('First Prompt');
        await runMenu('(Current)', 'Tag as Milestone');
        await answerInput('Release B');
        await waitFor(() => fs.readFileSync(historyFile('1'), 'utf8').includes('Release B'), 'Milestone was not saved');

        await editPrompt('First Prompt', '1', 'content C');
        await new EditorView().closeAllEditors();
        await expandRow('First Prompt');
        await runMenu('Release B', 'Apply Version');
        await waitFor(async () => (await new TextEditor().getText()).trim() === 'content B', 'Version was not loaded into the editor');
        await new TextEditor().save();
        await waitFor(() => saved('1')?.content === 'content B', 'Applied version was not saved');

        const versions = JSON.parse(fs.readFileSync(historyFile('1'), 'utf8')).versions as Array<{ content: string }>;
        expect(versions.map(v => v.content)).to.include.members(['content A', 'content B', 'content C']);
        await findRow('Release B');
    });

    it('Mask Prompt hides an e-mail address on disk, and Unmask restores it', async function () {
        const original = saved('3')!.content;
        await runMenu('Contact Prompt', 'Mask Prompt');
        await waitFor(() => !!saved('3') && !saved('3')!.content.includes('jane.doe@example.com'), 'Address was not masked');
        await runMenu('Contact Prompt', 'Unmask Prompt');
        await waitFor(() => saved('3')?.content === original, 'Content was not restored');
    });

    it('pinning a clipboard item turns it into a prompt and takes it out of the history', async function () {
        const text = `clipboard entry ${Date.now()}`;
        execFileSync(process.execPath, ['-e', `
            const { execFileSync } = require('child_process');
            const [c, ...a] = process.platform === 'win32' ? ['clip'] : process.platform === 'darwin' ? ['pbcopy'] : ['xclip', '-selection', 'clipboard'];
            execFileSync(c, a, { input: process.argv[1] });`, text]);
        await new Workbench().executeCommand('Refresh Clipboard History');
        const history = () => fs.readFileSync(path.join(home, '.quickprompt', 'clipboard-history.json'), 'utf8');
        await waitFor(() => history().includes(text), 'Copied text is not in the history');
        await clickInline(text, 'Pin to Prompts');
        await waitFor(() => readPrompts().some(p => p.content === text), 'Clipboard item was not saved as a prompt');
        await waitFor(() => !history().includes(text), 'Pinned item is still in the history');
    });

    it('a prompt added by an agent appears after Refresh, and local prompts stay', async function () {
        fs.writeFileSync(promptsFile(), JSON.stringify([...seed(), prompt('4', 'Agent Prompt', 'from an agent', 3)], null, 2));
        await new Workbench().executeCommand('Refresh Prompts');
        await findRow('Agent Prompt');
        await clickInline('Agent Prompt', 'Copy Prompt');
        await waitFor(() => readClipboard() === 'from an agent', 'New prompt cannot be used');
        expect(readPrompts()).to.have.length(4);
    });
});

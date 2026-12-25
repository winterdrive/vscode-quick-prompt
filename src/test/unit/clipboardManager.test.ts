import * as fs from 'fs';
import * as path from 'path';
import * as realOs from 'os';
import { ClipboardManager } from '../../ClipboardManager';
import * as vscode from 'vscode';
import { env } from 'vscode';

jest.mock('os', () => ({
    ...jest.requireActual('os'),
    homedir: jest.fn(),
}));
import * as os from 'os';

jest.useFakeTimers();

const readText = env.clipboard.readText as jest.Mock;
const homedirMock = os.homedir as jest.Mock;

async function flushMicrotasks(): Promise<void> {
    for (let i = 0; i < 10; i++) { await Promise.resolve(); }
}

function makeContext(): vscode.ExtensionContext {
    return new (vscode as any).ExtensionContext();
}

describe('ClipboardManager.checkClipboard', () => {
    let tmpDir: string;
    let manager: ClipboardManager;

    beforeEach(async () => {
        tmpDir = fs.mkdtempSync(path.join(realOs.tmpdir(), 'cm-test-'));
        homedirMock.mockReturnValue(tmpDir);
        readText.mockReset().mockResolvedValue('');
        manager = new ClipboardManager(makeContext());
        await flushMicrotasks();
    });

    afterEach(() => {
        manager.dispose();
        fs.rmSync(tmpDir, { recursive: true, force: true });
        jest.clearAllMocks();
    });

    // ── before history loaded ─────────────────────────────────────────────────

    it('returns false before history loads', async () => {
        const fresh = new ClipboardManager(makeContext());
        // no await — historyLoaded is still false
        const result = await fresh.checkClipboard('external');
        expect(result).toBe(false);
        fresh.dispose();
    });

    // ── valid new content ─────────────────────────────────────────────────────

    it('returns true and adds content when clipboard has valid new text', async () => {
        readText.mockResolvedValue('Hello World valid content');
        const result = await manager.checkClipboard('external');
        expect(result).toBe(true);
        expect(manager.getHistory()).toHaveLength(1);
        expect(manager.getHistory()[0].content).toBe('Hello World valid content');
    });

    it('records the correct source when called with vscode source', async () => {
        readText.mockResolvedValue('Some text copied from editor here');
        await manager.checkClipboard('vscode');
        expect(manager.getHistory()[0].source).toBe('vscode');
    });

    // ── duplicate / recent history ────────────────────────────────────────────

    it('returns false when content is same as lastClipboard (isDuplicate)', async () => {
        readText.mockResolvedValue('Unique long content string here');
        await manager.checkClipboard('external');
        const second = await manager.checkClipboard('external');
        expect(second).toBe(false);
        expect(manager.getHistory()).toHaveLength(1);
    });

    it('returns false when content is already in recent history', async () => {
        readText.mockResolvedValue('First item long enough here');
        await manager.checkClipboard('external');
        readText.mockResolvedValue('Second item long enough here');
        await manager.checkClipboard('external');
        readText.mockResolvedValue('First item long enough here');
        const result = await manager.checkClipboard('external');
        expect(result).toBe(false);
        expect(manager.getHistory()).toHaveLength(2);
    });

    // ── content filters ───────────────────────────────────────────────────────

    it('returns false when content is shorter than minLength (10 chars)', async () => {
        readText.mockResolvedValue('short');
        const result = await manager.checkClipboard('external');
        expect(result).toBe(false);
        expect(manager.getHistory()).toHaveLength(0);
    });

    it('returns false when content is pure numbers', async () => {
        readText.mockResolvedValue('1234567890');
        const result = await manager.checkClipboard('external');
        expect(result).toBe(false);
        expect(manager.getHistory()).toHaveLength(0);
    });

    it('returns false when content is empty', async () => {
        readText.mockResolvedValue('');
        const result = await manager.checkClipboard('external');
        expect(result).toBe(false);
        expect(manager.getHistory()).toHaveLength(0);
    });

    // ── throwOnError ──────────────────────────────────────────────────────────

    it('returns false silently when clipboard read fails (throwOnError=false)', async () => {
        readText.mockRejectedValue(new Error('Permission denied'));
        const result = await manager.checkClipboard('external', false);
        expect(result).toBe(false);
    });

    it('throws when clipboard read fails and throwOnError=true', async () => {
        readText.mockRejectedValue(new Error('Permission denied'));
        await expect(manager.checkClipboard('external', true)).rejects.toThrow('Permission denied');
    });
});

describe('ClipboardManager.loadHistory', () => {
    let tmpDir: string;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(realOs.tmpdir(), 'cm-loadhistory-test-'));
        homedirMock.mockReturnValue(tmpDir);
        readText.mockReset().mockResolvedValue('');
    });

    afterEach(() => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
        jest.clearAllMocks();
    });

    /** Waits for the real file, which takes longer than the microtasks. */
    async function load(): Promise<ClipboardManager> {
        const readFile = jest.spyOn(fs.promises, 'readFile');
        const manager = new ClipboardManager(makeContext());
        await readFile.mock.results[0].value;
        readFile.mockRestore();
        await flushMicrotasks();
        return manager;
    }

    it('resets history to [] when clipboard-history.json contains non-array JSON', async () => {
        const storageDir = path.join(tmpDir, '.quickprompt');
        fs.mkdirSync(storageDir, { recursive: true });
        fs.writeFileSync(path.join(storageDir, 'clipboard-history.json'), '{"not":"an-array"}', 'utf-8');

        const manager = await load();

        expect(manager.getHistory()).toEqual([]);
        manager.dispose();
    });

    it('resets history to [] when clipboard-history.json contains null', async () => {
        const storageDir = path.join(tmpDir, '.quickprompt');
        fs.mkdirSync(storageDir, { recursive: true });
        fs.writeFileSync(path.join(storageDir, 'clipboard-history.json'), 'null', 'utf-8');

        const manager = await load();

        expect(manager.getHistory()).toEqual([]);
        manager.dispose();
    });
});

describe('ClipboardManager fs error logging (PR #74 regression)', () => {
    let tmpDir: string;
    const fakePath = 'C:\\Users\\fakeuser\\.quickprompt\\clipboard-history.json';

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(realOs.tmpdir(), 'cm-fserr-test-'));
        homedirMock.mockReturnValue(tmpDir);
        readText.mockReset().mockResolvedValue('');
    });

    afterEach(() => {
        jest.restoreAllMocks();
        fs.rmSync(tmpDir, { recursive: true, force: true });
        jest.clearAllMocks();
    });

    it('does not leak the absolute storage path in logs when loadHistory fails to read the file', async () => {
        // File must exist so loadHistory takes the fs.promises.readFile() branch.
        const storageDir = path.join(tmpDir, '.quickprompt');
        fs.mkdirSync(storageDir, { recursive: true });
        fs.writeFileSync(path.join(storageDir, 'clipboard-history.json'), '[]', 'utf-8');

        const fsError = Object.assign(
            new Error(`ENOENT: no such file or directory, open '${fakePath}'`),
            { code: 'ENOENT' }
        );
        jest.spyOn(fs.promises, 'readFile').mockRejectedValueOnce(fsError);
        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

        const manager = new ClipboardManager(makeContext());
        await flushMicrotasks();

        const loggedMessages = errorSpy.mock.calls.map(call => call.join(' '));
        expect(loggedMessages.some(msg => msg.includes('ENOENT'))).toBe(true);
        expect(loggedMessages.some(msg => msg.includes('fakeuser'))).toBe(false);
        expect(loggedMessages.some(msg => msg.includes(fakePath))).toBe(false);

        manager.dispose();
    });

    it('does not leak the absolute storage path in logs when saveHistory fails to write the file', async () => {
        const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        const manager = new ClipboardManager(makeContext());
        await flushMicrotasks();

        // A folder in place of the file makes every save fail.
        fs.mkdirSync(path.join(tmpDir, '.quickprompt', 'clipboard-history.json'));
        readText.mockResolvedValue('Some long enough content to store');
        await manager.checkClipboard('external');

        const loggedMessages = errorSpy.mock.calls.map(call => call.join(' '));
        expect(loggedMessages.some(msg => msg.startsWith('Failed to save clipboard history file: '))).toBe(true);
        expect(loggedMessages.some(msg => msg.includes(path.basename(tmpDir)))).toBe(false);

        manager.dispose();
    });
});

describe('ClipboardManager.dispose', () => {
    let tmpDir: string;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(realOs.tmpdir(), 'cm-dispose-test-'));
        homedirMock.mockReturnValue(tmpDir);
        readText.mockReset().mockResolvedValue('');
    });

    afterEach(() => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
        jest.clearAllMocks();
    });

    it('disposes the window focus listener registered in the constructor', async () => {
        const disposeSpy = jest.fn();
        (vscode.window.onDidChangeWindowState as jest.Mock).mockReturnValueOnce({ dispose: disposeSpy });

        const manager = new ClipboardManager(makeContext());
        await flushMicrotasks();

        manager.dispose();

        expect(disposeSpy).toHaveBeenCalledTimes(1);
    });
});

describe('ClipboardManager in two windows', () => {
    let tmpDir: string;
    let first: ClipboardManager;
    let second: ClipboardManager;
    const contents = (manager: ClipboardManager) => manager.getHistory().map(item => item.content);
    const copy = async (text: string, ...managers: ClipboardManager[]) => {
        readText.mockResolvedValue(text);
        for (const manager of managers) { await manager.checkClipboard('external'); }
    };

    beforeEach(async () => {
        tmpDir = fs.mkdtempSync(path.join(realOs.tmpdir(), 'cm-windows-'));
        homedirMock.mockReturnValue(tmpDir);
        readText.mockReset().mockResolvedValue('');
        first = new ClipboardManager(makeContext());
        second = new ClipboardManager(makeContext());
        await flushMicrotasks();
    });
    afterEach(() => {
        first.dispose();
        second.dispose();
        fs.rmSync(tmpDir, { recursive: true, force: true });
        jest.clearAllMocks();
    });

    it('keeps what the other window recorded, without duplicates', async () => {
        await copy('copied in the first window', first);
        await copy('copied in the second window', second, first);
        expect(contents(first)).toEqual(['copied in the second window', 'copied in the first window']);
        expect(contents(second)).toEqual(contents(first));
    });

    it('does not bring back an entry that the other window removed', async () => {
        await copy('an entry to remove', first, second);
        first.removeFromHistory(first.getHistory()[0].id);
        await copy('an entry to remove', first, second);
        expect(contents(first)).toEqual([]);
        expect(contents(second)).toEqual([]);
    });

    it('notices a change of the other window that has the same modification time', async () => {
        const setTime = () => fs.utimesSync(path.join(tmpDir, '.quickprompt', 'clipboard-history.json'), 1_000_000, 1_000_000);
        await copy('an entry to remove', first, second);
        setTime();
        await copy('', first, second);
        first.removeFromHistory(first.getHistory()[0].id);
        setTime();
        await copy('', second);
        expect(contents(second)).toEqual([]);
    });
});

import { PromptFileSystemProvider } from '../../promptFileSystem';

describe('PromptFileSystemProvider.writeFile', () => {
    const text = (content: string) => new TextEncoder().encode(content);
    const options = { create: false, overwrite: true };

    it('reports a failed save, so that the editor keeps the unsaved text', async () => {
        const files = new PromptFileSystemProvider();
        files.setCallbacks(async () => { throw new Error('not loaded'); }, () => [{ id: 'ws:1', content: 'before' } as any]);
        const uri = files.getUriForPrompt('ws:1');
        await expect(files.writeFile(uri, text('after'), options)).rejects.toThrow('not loaded');
        expect(new TextDecoder().decode(files.readFile(uri))).toBe('before');
    });

    it('waits for the save and then serves the new text', async () => {
        const files = new PromptFileSystemProvider();
        const saved: string[] = [];
        files.setCallbacks(async (id, content) => { await Promise.resolve(); saved.push(`${id}=${content}`); }, () => []);
        const uri = files.getUriForPrompt('ws:1');
        await files.writeFile(uri, text('after'), options);
        expect(saved).toEqual(['ws:1=after']);
        expect(new TextDecoder().decode(files.readFile(uri))).toBe('after');
    });
});

import * as http from 'http';
import * as vscode from 'vscode';
import { OpenAICompatibleClient } from '../../ai/openAIClient';

describe('OpenAICompatibleClient.chat timeout', () => {
    const originalFetch = global.fetch;

    beforeEach(() => {
        jest.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({
            get: <T>(key: string, defaultValue: T): T => (key === 'timeout' ? (50 as unknown as T) : defaultValue),
        } as any);
    });

    afterEach(() => {
        global.fetch = originalFetch;
        jest.restoreAllMocks();
    });

    // Simulates a server that sends headers but then stalls the body until aborted.
    function mockStalledBodyFetch(): void {
        global.fetch = jest.fn((_url: unknown, init?: { signal?: AbortSignal }) => {
            const signal = init?.signal;
            const stalled = () => new Promise<never>((_resolve, reject) => {
                signal?.addEventListener('abort', () => {
                    const err = new Error('aborted');
                    err.name = 'AbortError';
                    reject(err);
                });
            });
            return Promise.resolve({ ok: true, status: 200, json: stalled, text: stalled });
        }) as any;
    }

    it('aborts a response whose body stalls after headers arrive', async () => {
        mockStalledBodyFetch();
        const client = new OpenAICompatibleClient();

        await expect(client.chat([{ role: 'user', content: 'hi' }])).rejects.toThrow('Request timed out after 50ms');
    });

    it('returns content and clears the timer on success', async () => {
        const clearSpy = jest.spyOn(global, 'clearTimeout');
        global.fetch = jest.fn(() => Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({ choices: [{ message: { content: ' ok ' } }] }),
        })) as any;
        const client = new OpenAICompatibleClient();

        await expect(client.chat([{ role: 'user', content: 'hi' }])).resolves.toBe('ok');
        expect(clearSpy).toHaveBeenCalled();
    });
});

describe('OpenAI-compatible titles on hosts without fetch', () => {
    const originalFetch = global.fetch;
    let server: http.Server;

    beforeEach(async () => {
        global.fetch = undefined as any;
        server = http.createServer();
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        const address = server.address();
        if (!address || typeof address === 'string') { throw new Error('No test port'); }
        const config: Record<string, unknown> = {
            endpoint: 'http://127.0.0.1:' + address.port + '/v1', timeout: 1000
        };
        jest.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({
            get: (key: string, fallback: unknown) => config[key] ?? fallback
        } as any);
    });

    afterEach(async () => {
        global.fetch = originalFetch;
        jest.restoreAllMocks();
        await new Promise<void>(resolve => server.close(() => resolve()));
    });

    it('posts the prompt to the selected endpoint and reads a UTF-8 response', async () => {
        let path: string | undefined;
        let body = '';
        server.on('request', (req, res) => {
            path = req.url;
            req.setEncoding('utf8');
            req.on('data', chunk => { body += chunk; });
            req.on('end', () => res.end(JSON.stringify({ choices: [{ message: { content: '摘要' } }] })));
        });
        const messages = [{ role: 'user' as const, content: '請整理內容' }];
        await expect(new OpenAICompatibleClient().chat(messages)).resolves.toBe('摘要');
        expect(path).toBe('/v1/chat/completions');
        expect(JSON.parse(body).messages).toEqual(messages);
    });

    it('aborts when only part of the response body arrives', async () => {
        server.on('request', (_req, res) => res.write('{'));
        await expect(new OpenAICompatibleClient().chat([])).rejects.toThrow('Request timed out after 1000ms');
    });
});

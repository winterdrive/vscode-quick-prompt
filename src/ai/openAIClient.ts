import * as http from 'http';
import * as https from 'https';
import * as vscode from 'vscode';

/**
 * OpenAI chat message format
 */
interface OpenAIMessage {
    role: 'system' | 'user' | 'assistant';
    content: string;
}

/**
 * OpenAI-compatible API response shape
 */
interface OpenAIChatResponse {
    choices: Array<{
        message: {
            content: string;
        };
    }>;
    model?: string;
    error?: {
        message: string;
    };
}

/**
 * Connection test result
 */
export interface ConnectionTestResult {
    ok: boolean;
    model?: string;
    error?: string;
}

// VS Code 1.79 uses Node 16 without global fetch. Use its built-in transport
// and keep the same timeout active until the entire response has arrived.
function postWithoutFetch(endpoint: string, headers: Record<string, string>, body: string,
    signal: AbortSignal): Promise<OpenAIChatResponse> {
    return new Promise((resolve, reject) => {
        const url = new URL(endpoint);
        const transport = url.protocol === 'https:' ? https : http;
        const request = transport.request(url, {
            method: 'POST',
            headers: { ...headers, 'Content-Length': Buffer.byteLength(body) },
            signal
        }, response => {
            let text = '';
            response.setEncoding('utf8');
            response.on('data', chunk => { text += chunk; });
            response.on('error', reject);
            response.on('end', () => {
                const status = response.statusCode ?? 0;
                if (status < 200 || status >= 300) {
                    reject(new Error('HTTP ' + status));
                    return;
                }
                try { resolve(JSON.parse(text)); } catch (error) { reject(error); }
            });
        });
        request.on('error', reject);
        request.end(body);
    });
}

/**
 * Lightweight OpenAI-compatible HTTP client
 *
 * Uses native fetch when available and Node HTTP(S) otherwise.
 * Supports Ollama, LM Studio, and any OpenAI-compatible endpoint.
 */
export class OpenAICompatibleClient {
    private endpoint!: string;
    private model!: string;
    private apiKey!: string;
    private timeout!: number;

    constructor() {
        this.reload();
    }

    /**
     * Reload configuration from VS Code settings
     */
    reload(): void {
        const cfg = vscode.workspace.getConfiguration('quickPrompt.ai.openaiCompatible');
        this.endpoint = cfg.get<string>('endpoint', 'http://localhost:11434/v1').replace(/\/$/, '');
        this.model    = cfg.get<string>('model', 'qwen2.5:0.5b');
        this.apiKey   = cfg.get<string>('apiKey', '');
        this.timeout  = cfg.get<number>('timeout', 15000);
    }

    /**
     * Send a chat completion request and return the assistant's reply text
     */
    async chat(messages: OpenAIMessage[], maxTokens: number = 60): Promise<string> {
        const url = `${this.endpoint}/chat/completions`;

        const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            ...(this.apiKey ? { 'Authorization': `Bearer ${this.apiKey}` } : {})
        };

        const body = JSON.stringify({
            model: this.model,
            messages,
            max_tokens: maxTokens,
            temperature: 0.1,
            stream: false
        });

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), this.timeout);

        try {
            let data: OpenAIChatResponse;
            if (typeof fetch === 'function') {
                const response = await fetch(url, {
                    method: 'POST',
                    headers,
                    body,
                    signal: controller.signal
                });
                if (!response.ok) {
                    const errText = await response.text().catch(() => '');
                    throw new Error(`HTTP ${response.status}: ${errText}`);
                }
                data = await response.json() as OpenAIChatResponse;
            } else {
                data = await postWithoutFetch(url, headers, body, controller.signal);
            }

            if (data.error) {
                throw new Error(data.error.message);
            }

            const content = data.choices?.[0]?.message?.content?.trim() ?? '';
            if (!content) {
                throw new Error('Empty response from API');
            }

            return content;

        } catch (err: any) {
            if (controller.signal.aborted || err.name === 'AbortError') {
                throw new Error(`Request timed out after ${this.timeout}ms`);
            }
            throw err;
        } finally {
            // Keep the timer alive until the body has been read, so a stalled
            // response body is still aborted instead of hanging indefinitely.
            clearTimeout(timeoutId);
        }
    }

    /**
     * Test connectivity: send a minimal chat request and verify the response
     */
    async testConnection(): Promise<ConnectionTestResult> {
        try {
            await this.chat([
                { role: 'user', content: 'Reply with "ok" only.' }
            ], 5);

            return {
                ok: true,
                model: this.model
            };
        } catch (err: any) {
            return {
                ok: false,
                error: err.message ?? String(err)
            };
        }
    }

    /**
     * Get current configuration snapshot for logging/debug
     */
    getConfig(): { endpoint: string; model: string; timeout: number } {
        return { endpoint: this.endpoint, model: this.model, timeout: this.timeout };
    }
}

// Keep paths, model responses and prompt fragments out of logs and notifications.
export function formatErrorForDisplay(error: unknown): string {
    if (error && typeof error === 'object' && 'code' in error) {
        const code = error.code;
        if (typeof code === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,47}$/.test(code)) { return code; }
    }
    return 'unknown error';
}

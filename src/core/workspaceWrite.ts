import * as fs from 'fs';
import * as path from 'path';

export class WorkspaceConflict extends Error {
    constructor() {
        super('Quick Prompt data changed or is busy. Refresh and retry.');
    }
}

// All windows and stdio servers share this short-lived, exclusive writer lock.
// Never take over a lock based on age: a paused writer could still resume.
export async function withWorkspaceWrite<T>(directory: string, write: () => T | Promise<T>): Promise<T> {
    fs.mkdirSync(directory, { recursive: true });
    const lock = path.join(directory, '.quickprompt-write.lock');
    try {
        fs.mkdirSync(lock);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') { throw new WorkspaceConflict(); }
        throw error;
    }
    try {
        return await write();
    } finally {
        fs.rmdirSync(lock);
    }
}

export function assertUnchanged(file: string, snapshot: string | undefined): void {
    let actual: string | undefined;
    try {
        actual = fs.readFileSync(file, 'utf8');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') { throw error; }
    }
    if (actual !== snapshot) { throw new WorkspaceConflict(); }
}

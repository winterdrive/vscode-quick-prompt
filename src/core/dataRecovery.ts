/**
 * Recovery of partly damaged JSON data files — pure Node.js, no vscode dependency.
 * Shared by the editor and the MCP server so both keep the same entries.
 */

import * as fs from 'fs';
import * as path from 'path';
import type { PromptVersion, VersionHistory } from './types.js';

/**
 * Copy a file before any of its content is left out of the loaded data.
 * Named after the modification time, so loading the same damaged file again
 * does not add another copy. Throws when no copy can be made: callers must not
 * continue, because the next save would overwrite the only original.
 */
export function backupDamagedFile(file: string): void {
    const backup = `${file}.backup.${Math.trunc(fs.statSync(file).mtimeMs)}`;
    try {
        fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL);
        console.error(`[Quick Prompt] Damaged data found. Original kept as ${path.basename(backup)}`);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') { throw error; }
    }
}

/** Remove the copies made by backupDamagedFile, for when the user deletes the data itself. */
export function removeBackups(file: string): void {
    const prefix = `${path.basename(file)}.backup.`;
    const directory = path.dirname(file);
    if (!fs.existsSync(directory)) { return; }
    for (const name of fs.readdirSync(directory)) {
        if (name.startsWith(prefix)) { fs.unlinkSync(path.join(directory, name)); }
    }
}

/**
 * Keep every entry that still has a title or content, filling in the missing one.
 * `damaged` is true when a stored value was left out.
 */
export function recoverPromptEntries(entries: unknown[]): { entries: any[]; damaged: boolean } {
    let damaged = false;
    const recovered: any[] = [];
    for (const entry of entries) {
        const { title, content } = (entry ?? {}) as { title?: unknown; content?: unknown };
        const hasTitle = typeof title === 'string';
        const hasContent = typeof content === 'string';
        if ((!hasTitle && title != null) || (!hasContent && content != null)) { damaged = true; }
        if (!hasTitle && !hasContent) {
            damaged = true;
            continue;
        }
        recovered.push({
            ...(entry as object),
            title: hasTitle ? title : (content as string).trim().split(/\r?\n/)[0].slice(0, 50),
            content: hasContent ? content : '',
        });
    }
    return { entries: recovered, damaged };
}

function isVersion(value: unknown): value is PromptVersion {
    const version = value as PromptVersion | null;
    return typeof version?.versionId === 'string' && typeof version.content === 'string';
}

/**
 * Parse a history file, leaving out unusable versions. A currentVersionId that
 * no longer matches a version moves to the newest one (versions are newest first).
 */
export function parseHistory(raw: string, promptId: string, historyPath: string): VersionHistory {
    let parsed: Partial<VersionHistory> | null = null;
    try {
        parsed = JSON.parse(raw);
    } catch { /* handled below as unusable */ }

    if (!Array.isArray(parsed?.versions)) {
        backupDamagedFile(historyPath);
        return { promptId, versions: [], currentVersionId: '' };
    }

    const versions = parsed.versions.filter(isVersion);
    if (versions.length !== parsed.versions.length) { backupDamagedFile(historyPath); }

    const currentVersionId = versions.some(v => v.versionId === parsed.currentVersionId)
        ? parsed.currentVersionId!
        : versions[0]?.versionId ?? '';
    return { ...parsed, promptId, versions, currentVersionId };
}

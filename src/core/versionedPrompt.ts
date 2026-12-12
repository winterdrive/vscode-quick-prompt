import type { PromptManager } from './PromptManager.js';
import type { VersionManager } from './VersionManager.js';

// Both the Agents Window and the MCP dispatcher hold the workspace write lock.
export function createVersionedPrompt(prompts: PromptManager, versions: VersionManager,
    title: string, content: string, pinned?: boolean) {
    const prompt = prompts.createPrompt(title, content, { titleSource: 'user', pinned });
    const version = versions.createVersion(prompt.id, { content, changeType: 'create' });
    prompt.meta = {
        totalVersions: versions.listVersions(prompt.id).versions.length,
        latestVersionId: version.versionId
    };
    prompts.updateMeta(prompt.id, prompt.meta);
    return prompt;
}

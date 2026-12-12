/**
 * QuickPrompt MCP Server Implementation
 *
 * This file is responsible for:
 * - Initializing the low-level MCP Server (Logging / Prompts / Resources / Tools)
 * - Registering 17 tools covering prompt CRUD, version history, and clipboard
 * - Handling tool call requests and routing them to Tool classes
 * - Supporting the MCP Roots protocol for dynamically obtaining the workspace path
 * - Structured MCP Logging
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  LoggingLevel,
  ReadResourceRequestSchema,
  RootsListChangedNotificationSchema,
  SetLevelRequestSchema,
  type Root,
} from '@modelcontextprotocol/sdk/types.js';
import * as path from 'path';
import * as fs from 'fs';
import { PatternEngine } from '../../src/privacy/masking/patternEngine.js';
import { withWorkspaceWrite } from '../../src/core/workspaceWrite.js';
import { fileURLToPath, pathToFileURL } from 'url';
import { z } from 'zod';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { zodToJsonSchema } from './utils/zodToJsonSchema.js';
import { toMcpResult, createError } from './utils/ResponseFactory.js';
import { ErrorType, type ToolResponse } from './types.js';
import { PromptManager } from '../../src/core/PromptManager.js';
import { VersionManager } from '../../src/core/VersionManager.js';
import { PromptTools } from './tools/promptTools.js';
import { VersionTools } from './tools/versionTools.js';
import type { WorkspaceBinding } from './workspaceTypes.js';
import { ClipboardTools } from './tools/clipboardTools.js';

const SERVER_NAME = 'quickprompt';
const SERVER_VERSION = '0.1.0';

// ── Logging ────────────────────────────────────────────────────────────────────

const LOG_LEVEL_ORDER: LoggingLevel[] = [
  'debug', 'info', 'notice', 'warning', 'error', 'critical', 'alert', 'emergency',
];

// ── Tool definitions (Zod schemas) ─────────────────────────────────────────────

const TOOL_DEFS = {
  // ── Prompt Management ──────────────────────────────────────────────────────
  list_prompts: {
    description: 'List all prompts with summary information including id, title, use_count, pinned status, and creation time.',
    schema: {},
  },
  get_prompt: {
    description: 'Get a single prompt by ID. Returns full content plus metadata.',
    schema: {
      id: z.string().describe('The unique prompt ID.'),
      workspaceId: z.string().optional().describe('Stable workspace id from list_prompts; use this to disambiguate duplicate workspace names.'),
      workspaceUri: z.string().optional().describe('Workspace URI from list_prompts; use this to disambiguate duplicate workspace names.'),
    },
  },
  create_prompt: {
    description: 'Create a new prompt with title and content. Returns the newly created prompt.',
    schema: {
      title: z.string().describe('The prompt title.'),
      content: z.string().describe('The prompt content text.'),
      pinned: z.boolean().optional().describe('Whether to pin the prompt (default: false).'),
      workspace: z.string().optional().describe('The workspace folder name to create the prompt in.'),
      workspaceId: z.string().optional().describe('Stable workspace id from list_prompts.'),
      workspaceUri: z.string().optional().describe('Workspace URI from list_prompts.'),
    },
  },
  edit_prompt: {
    description: 'Edit an existing prompt. Supports updating title and/or content. Automatically creates a version history entry for content changes.',
    schema: {
      id: z.string().describe('The prompt ID to edit.'),
      title: z.string().optional().describe('New title (omit to keep unchanged).'),
      content: z.string().optional().describe('New content (omit to keep unchanged).'),
      workspaceId: z.string().optional().describe('Stable workspace id from list_prompts; use this to disambiguate duplicate workspace names.'),
      workspaceUri: z.string().optional().describe('Workspace URI from list_prompts; use this to disambiguate duplicate workspace names.'),
    },
  },
  delete_prompt: {
    description: 'Delete a prompt by ID. Also deletes its version history.',
    schema: {
      id: z.string().describe('The prompt ID to delete.'),
      workspaceId: z.string().optional().describe('Stable workspace id from list_prompts; use this to disambiguate duplicate workspace names.'),
      workspaceUri: z.string().optional().describe('Workspace URI from list_prompts; use this to disambiguate duplicate workspace names.'),
    },
  },
  toggle_pin: {
    description: 'Toggle the pinned state of a prompt.',
    schema: {
      id: z.string().describe('The prompt ID to toggle pin.'),
      workspaceId: z.string().optional().describe('Stable workspace id from list_prompts; use this to disambiguate duplicate workspace names.'),
      workspaceUri: z.string().optional().describe('Workspace URI from list_prompts; use this to disambiguate duplicate workspace names.'),
    },
  },
  move_prompt: {
    description: 'Move a prompt up or down in the display order.',
    schema: {
      id: z.string().describe('The prompt ID to move.'),
      direction: z.enum(['up', 'down']).describe('Direction to move: "up" or "down".'),
      workspaceId: z.string().optional().describe('Stable workspace id from list_prompts; use this to disambiguate duplicate workspace names.'),
      workspaceUri: z.string().optional().describe('Workspace URI from list_prompts; use this to disambiguate duplicate workspace names.'),
    },
  },
  search_prompts_fuzzy: {
    description: 'Fuzzy semantic search for prompts based on user\'s spoken or typed intent. Matches against titles and content. Use this to heavily tolerate homophones (e.g. from speech-to-text) or fat-finger typos.',
    schema: {
      query: z.string().describe('The natural language spoken keyword or fuzzy concept to search for.'),
    },
  },
  copy_prompt_content: {
    description: 'Get the content of a prompt ready for clipboard use. Increments use_count.',
    schema: {
      id: z.string().describe('The prompt ID to copy.'),
      workspaceId: z.string().optional().describe('Stable workspace id from list_prompts; use this to disambiguate duplicate workspace names.'),
      workspaceUri: z.string().optional().describe('Workspace URI from list_prompts; use this to disambiguate duplicate workspace names.'),
    },
  },

  // ── Version History ──────────────────────────────────────────────────────────
  list_versions: {
    description: 'List all version history entries for a specific prompt, including milestones.',
    schema: {
      promptId: z.string().describe('The prompt ID to list versions for.'),
      workspaceId: z.string().optional().describe('Stable workspace id from list_prompts; use this to disambiguate duplicate workspace names.'),
      workspaceUri: z.string().optional().describe('Workspace URI from list_prompts; use this to disambiguate duplicate workspace names.'),
    },
  },
  get_version: {
    description: 'Get the content of a specific version.',
    schema: {
      promptId: z.string().describe('The prompt ID.'),
      versionId: z.string().describe('The version ID to retrieve.'),
      workspaceId: z.string().optional().describe('Stable workspace id from list_prompts; use this to disambiguate duplicate workspace names.'),
      workspaceUri: z.string().optional().describe('Workspace URI from list_prompts; use this to disambiguate duplicate workspace names.'),
    },
  },
  apply_version: {
    description: 'Restore a prompt to a specific version. The current content is saved as a new version before restoring.',
    schema: {
      promptId: z.string().describe('The prompt ID.'),
      versionId: z.string().describe('The version ID to restore to.'),
      workspaceId: z.string().optional().describe('Stable workspace id from list_prompts; use this to disambiguate duplicate workspace names.'),
      workspaceUri: z.string().optional().describe('Workspace URI from list_prompts; use this to disambiguate duplicate workspace names.'),
    },
  },
  delete_version: {
    description: 'Delete a specific version entry. The most recent version cannot be deleted.',
    schema: {
      promptId: z.string().describe('The prompt ID.'),
      versionId: z.string().describe('The version ID to delete.'),
      workspaceId: z.string().optional().describe('Stable workspace id from list_prompts; use this to disambiguate duplicate workspace names.'),
      workspaceUri: z.string().optional().describe('Workspace URI from list_prompts; use this to disambiguate duplicate workspace names.'),
    },
  },
  tag_milestone: {
    description: 'Tag a version as a named milestone. Milestones are protected from automatic pruning.',
    schema: {
      promptId: z.string().describe('The prompt ID.'),
      versionId: z.string().describe('The version ID to tag.'),
      name: z.string().describe('The milestone name (e.g., "v1.0", "before-refactor").'),
      workspaceId: z.string().optional().describe('Stable workspace id from list_prompts; use this to disambiguate duplicate workspace names.'),
      workspaceUri: z.string().optional().describe('Workspace URI from list_prompts; use this to disambiguate duplicate workspace names.'),
    },
  },
  rename_milestone: {
    description: 'Rename an existing milestone.',
    schema: {
      promptId: z.string().describe('The prompt ID.'),
      versionId: z.string().describe('The version ID.'),
      newName: z.string().describe('The new milestone name.'),
      workspaceId: z.string().optional().describe('Stable workspace id from list_prompts; use this to disambiguate duplicate workspace names.'),
      workspaceUri: z.string().optional().describe('Workspace URI from list_prompts; use this to disambiguate duplicate workspace names.'),
    },
  },
  remove_milestone: {
    description: 'Remove the milestone tag from a version (the version itself is kept).',
    schema: {
      promptId: z.string().describe('The prompt ID.'),
      versionId: z.string().describe('The version ID to un-tag.'),
      workspaceId: z.string().optional().describe('Stable workspace id from list_prompts; use this to disambiguate duplicate workspace names.'),
      workspaceUri: z.string().optional().describe('Workspace URI from list_prompts; use this to disambiguate duplicate workspace names.'),
    },
  },

  // ── Clipboard History ────────────────────────────────────────────────────────
  get_clipboard_item: {
    description: 'Get a specific clipboard history item by its index. ALways translate the user\'s oral/natural language reference (e.g., "second copy", "拷貝二號") into the corresponding integer index (0, 1, 2...).',
    schema: {
      index: z.number().describe('The 0-based integer index of the clipboard item (0 is the most recent).'),
    },
  },

};

// ── Prompt templates ────────────────────────────────────────────────────────────

const PROMPT_DEFS = [
  {
    name: 'quickprompt:organize-prompts',
    description: 'Guide the AI to review and organize prompts — clean up duplicates, improve titles, and pin frequently used ones.',
    arguments: [],
  },
  {
    name: 'quickprompt:version-review',
    description: 'Guide the AI to review version history of a prompt, identify key milestones, and clean up old versions.',
    arguments: [
      {
        name: 'promptId',
        description: 'The prompt ID to review versions for.',
        required: true,
      },
    ],
  },
];

// ── Resource definitions ────────────────────────────────────────────────────────

const CONSOLIDATED_RESOURCE = {
  uri: 'quickprompt://docs/complete',
  name: 'QuickPrompt Complete Reference',
  description: 'The single authoritative reference for QuickPrompt MCP: data schema, safety rules, privacy masking patterns, and prompt management best practices.',
  mimeType: 'text/markdown',
};

const CONSOLIDATED_CONTENT = `# QuickPrompt Complete Reference

> The single authoritative reference for QuickPrompt MCP. Read this before performing any operation.

---

## 1. Data Structure

### prompts.json (.vscode/prompts.json)
\`\`\`json
{
  "prompts": [
    {
      "id": "uuid",
      "title": "Prompt Title",
      "content": "The full prompt text...",
      "use_count": 0,
      "last_used": null,
      "created_at": "2024-01-01T00:00:00.000Z",
      "pinned": false,
      "order": 0,
      "titleSource": "user|ai",
      "meta": {}
    }
  ]
}
\`\`\`

### Version History (.vscode/.quickprompt/history/<id>.history.json)
\`\`\`json
{
  "promptId": "uuid",
  "versions": [
    {
      "versionId": "uuid",
      "content": "versioned content...",
      "timestamp": "ISO8601",
      "changeType": "create|edit|restore",
      "milestone": { "label": "v1.0", "createdAt": 1704067200000 }
    }
  ]
}
\`\`\`

### Privacy Dictionary (.vscode/privacy-dictionary.json)
Array of: \`{ id, pattern, isRegex, label, enabled, note, createdAt, updatedAt }\`

---

## 2. Safety Rules

1. **Optimistic locking** — all writes check file mtime. On conflict, operations retry up to 3 times.
2. **Workspace boundary** — all file paths are resolved within the workspace root. No escaping allowed.
3. **Version protection** — the most recent version cannot be deleted. Milestones are protected from auto-pruning.
4. **Privacy first** — when handling user content, always offer to mask sensitive data before sharing.
5. **Backup on corruption** — if prompts.json is corrupted, the system auto-recovers from backup.

---

## 3. Privacy Masking Patterns

The following sensitive data types are automatically detected and masked:
- Email addresses, phone numbers, IP addresses (v4 & v6)
- Credit card numbers, Social Security Numbers
- API keys and tokens (Bearer, AWS, GitHub, Slack, Stripe, etc.)
- URLs with credentials, JWT tokens
- Private keys (PEM format), passwords in connection strings
- Custom dictionary words (user-defined, highest priority)

---

## 4. Common Workflows

### Prompt Management
1. \`list_prompts\` — view all prompts
2. \`create_prompt\` — create a new prompt
3. \`edit_prompt\` — modify content (auto-creates version)
4. \`search_prompts\` — find prompts by keyword
5. \`copy_prompt_content\` — copy content and track usage

### Version Control
1. \`list_versions\` — see all versions for a prompt
2. \`tag_milestone\` — mark important versions
3. \`apply_version\` — restore a previous version
4. \`delete_version\` — remove unneeded versions

`;

// ── QuickPromptMCPServer ───────────────────────────────────────────────────────

export class QuickPromptMCPServer {
  private server: Server;
  private currentLogLevel?: LoggingLevel = process.env.QUICKPROMPT_MCP_DEBUG ? 'debug' : undefined;

  // Multi-workspace data structure
  private workspaces: Map<string, WorkspaceBinding> = new Map();
  private primaryWorkspaceId: string = '';

  // Tool handlers
  private promptTools?: PromptTools;
  private versionTools?: VersionTools;
  private clipboardTools: ClipboardTools;

  constructor(workspaceRoot?: string, private readonly pinned = false) {
    this.clipboardTools = new ClipboardTools();
    this.server = new Server(
      { name: SERVER_NAME, version: SERVER_VERSION },
      {
        capabilities: {
          tools: { listChanged: true },
          prompts: { listChanged: false },
          resources: {},
          logging: {},
        },
      },
    );

    // Initialize tools with dynamic workspace lookup helpers
    this.promptTools = new PromptTools(
      (name) => this.getWorkspaceData(name),
      () => this.getAllWorkspacesData(),
      pinned
    );
    this.versionTools = new VersionTools(
      (name) => this.getWorkspaceData(name)
    );

    if (workspaceRoot) {
      this.updateWorkspaceRoot(workspaceRoot);
    }

    this.registerHandlers();
  }

  // ── Logging ──────────────────────────────────────────────────────────────────

  private shouldLog(level: LoggingLevel): boolean {
    if (!this.currentLogLevel) return false;
    return LOG_LEVEL_ORDER.indexOf(level) >= LOG_LEVEL_ORDER.indexOf(this.currentLogLevel);
  }

  private log(level: LoggingLevel, message: string, data?: unknown): void {
    if (this.shouldLog(level)) {
      console.error(`[${level.toUpperCase()}] ${message}`, data !== undefined ? data : '');
      void this.server.sendLoggingMessage({ level, data: data !== undefined ? { message, data } : { message } });
    }
  }

  // ── Workspace ─────────────────────────────────────────────────────────────────

  getWorkspaceData(workspaceRef?: string): WorkspaceBinding | undefined {
    if (!workspaceRef && this.workspaces.size !== 1) { return undefined; }
    const ref = workspaceRef || this.primaryWorkspaceId;
    if (!ref) {
      return undefined;
    }

    const exact = this.workspaces.get(ref);
    if (exact) {
      return exact;
    }

    const matches = Array.from(this.workspaces.values()).filter(ws =>
      ws.name === ref ||
      ws.uri === ref ||
      ws.rootPath === ref ||
      path.resolve(ws.rootPath) === path.resolve(ref)
    );
    return matches.length === 1 ? matches[0] : undefined;
  }

  getAllWorkspacesData(): WorkspaceBinding[] {
    return Array.from(this.workspaces.values());
  }

  private updateWorkspaceRoot(newWorkspaceRoot: string): void {
    const resolvedPath = path.resolve(newWorkspaceRoot);
    const uri = QuickPromptMCPServer.toWorkspaceUri(resolvedPath);
    const id = QuickPromptMCPServer.getWorkspaceId(uri);
    const name = path.basename(resolvedPath) || 'Default';

    this.workspaces.clear();
    this.workspaces.set(id, {
      id,
      name,
      uri,
      rootPath: resolvedPath,
      promptManager: new PromptManager(resolvedPath),
      versionManager: new VersionManager(resolvedPath)
    });
    this.primaryWorkspaceId = id;

    this.log('info', `Workspace [${name}] initialized from CLI: ${path.basename(resolvedPath)}`);
  }

  private static toWorkspaceUri(rootPath: string): string {
    return pathToFileURL(rootPath).href;
  }

  private static getWorkspaceId(workspaceUri: string): string {
    return Buffer.from(workspaceUri, 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
  }

  private clearRoots(): void {
    this.workspaces.clear();
    this.primaryWorkspaceId = '';
  }

  private updateWorkspaceFromRoots(roots: Root[]): void {
    this.clearRoots();
    const nameCount = new Map<string, number>();

    for (let i = 0; i < roots.length; i++) {
      const root = roots[i];
      let rootPath: string;
      try {
        rootPath = fileURLToPath(root.uri);
      } catch {
        continue;
      }

      let name = root.name;
      if (!name) {
        name = path.basename(rootPath) || `Folder-${i + 1}`;
      }

      const count = nameCount.get(name) || 0;
      nameCount.set(name, count + 1);
      if (count > 0) {
        name = `${name} (${count})`;
      }

      try {
        const stats = fs.statSync(rootPath);
        if (stats.isDirectory()) {
          const resolvedPath = path.resolve(rootPath);
          const uri = QuickPromptMCPServer.toWorkspaceUri(resolvedPath);
          const id = QuickPromptMCPServer.getWorkspaceId(uri);
          this.workspaces.set(id, {
            id,
            name,
            uri,
            rootPath: resolvedPath,
            promptManager: new PromptManager(resolvedPath),
            versionManager: new VersionManager(resolvedPath)
          });

          if (!this.primaryWorkspaceId) {
            this.primaryWorkspaceId = id;
          }
          this.log('info', `Workspace [${name}] loaded from MCP Roots: ${path.basename(resolvedPath)}`);
        } else {
          this.log('warning', `Root path is not a directory: ${path.basename(rootPath)}`);
        }
      } catch (error) {
        this.log('error', `Cannot access root path ${path.basename(rootPath)}`, error instanceof Error ? error.message : String(error));
      }
    }
  }

  getWorkspaceRoot(): string | undefined {
    // Return primary workspace path for compat with index.ts logging/caching
    return this.workspaces.get(this.primaryWorkspaceId)?.rootPath;
  }

  // ── Tool call wrapper ─────────────────────────────────────────────────────────

  private async wrap(fn: () => Promise<ToolResponse<unknown>> | ToolResponse<unknown>) {
    if (this.workspaces.size === 0) {
      return toMcpResult(createError(
        ErrorType.NOT_INITIALIZED,
        'No workspaces initialized. Please ensure the client supports the MCP Roots protocol, or specify a workspace path via command-line arguments.',
      ));
    }
    try {
      const result = await fn();
      return toMcpResult(result);
    } catch (error) {
      return toMcpResult(createError(
        ErrorType.INTERNAL_ERROR,
        error instanceof Error ? error.message : String(error),
      ));
    }
  }

  /** Parse and validate tool arguments through the tool's Zod schema. */
  private parseArgs<S extends z.ZodRawShape>(schema: S, args: unknown): z.infer<z.ZodObject<S>> {
    const parsed = z.object(schema).parse(args ?? {});
    if (this.blockedInPinnedMode(parsed)) {
      throw new Error('Review this prompt or its history in the editor before using it with an agent.');
    }
    return parsed;
  }

  // A stdio client cannot display the editor's privacy confirmation. Check full
  // values before truncation, including versions from before a reversible mask.
  private blockedInPinnedMode(args: Record<string, unknown> | undefined): boolean {
    if (!this.pinned || !args) { return false; }
    const sensitive = (value: unknown) => typeof value === 'string' && PatternEngine.detect(value);
    if ([args.title, args.content, args.name, args.newName].some(sensitive)) { return true; }
    const ref = args.promptId ?? args.id;
    if (typeof ref !== 'string' || !ref.includes(':')) { return false; }
    const ws = this.getWorkspaceData();
    if (!ws) { return true; }
    const id = ref.slice(ref.indexOf(':') + 1);
    const prompt = ws.promptManager.getPrompt(id);
    if (!prompt || sensitive(prompt.title) || sensitive(prompt.content)) { return true; }
    if (args.promptId !== undefined) {
      if (prompt.privacyMeta || PatternEngine.hasMaskedTokens(prompt.content)) { return true; }
      return ws.versionManager.listVersions(id).versions.some(v =>
        sensitive(v.content) || sensitive(v.milestone?.label));
    }
    return !!prompt.privacyMeta && args.content !== undefined;
  }

  // ── Register all MCP handlers ─────────────────────────────────────────────────

  private registerHandlers(): void {
    // 1. Logging level
    this.server.setRequestHandler(SetLevelRequestSchema, async ({ params }) => {
      this.currentLogLevel = params.level;
      this.log('info', `Log level set to: ${params.level}`);
      return {};
    });

    // 2. Tools — list
    this.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: Object.entries(TOOL_DEFS).filter(([name]) =>
        !this.pinned || name !== 'get_clipboard_item'
      ).map(([name, def]) => ({
        name,
        description: def.description,
        inputSchema: zodToJsonSchema(def.schema),
      })),
    }));

    // 3. Tools — call
    this.server.setRequestHandler(CallToolRequestSchema, async (req) => {
      const { name, arguments: args } = req.params;
      this.log('debug', 'call_tool: ' + name);
      // Hold one lock across the prompt, its version and metadata. Resolve from
      // validated inputs, using the same workspace priority as the tool classes.
      const write = <T extends { workspaceId?: string; workspaceUri?: string; workspace?: string;
          id?: string; promptId?: string }>(schema: z.ZodRawShape, run: (input: T) => Promise<ToolResponse<unknown>>) =>
        this.wrap(async () => {
          const input = z.object(schema).parse(args ?? {}) as T;
          const prefix = (input.id ?? input.promptId)?.split(':')[0];
          const ws = this.getWorkspaceData(input.workspaceId || input.workspaceUri || input.workspace || prefix);
          if (!ws) { return createError(ErrorType.NOT_FOUND, 'Select a valid workspace for this operation.'); }
          return withWorkspaceWrite(path.join(ws.rootPath, '.vscode'), () => {
            if (this.blockedInPinnedMode(input)) {
              return createError(ErrorType.VALIDATION_ERROR,
                'Review this prompt or its history in the editor before using it with an agent.');
            }
            return run(input);
          });
        });

      for (const ws of this.workspaces.values()) {
        ws.promptManager.clearCache();
        ws.versionManager.clearCache();
      }

      switch (name) {
        // ── Prompt Management ──────────────────────────────────────────────
        case 'list_prompts':
          return this.wrap(() => this.promptTools!.listPrompts());
        case 'get_prompt':
          return this.wrap(() => this.promptTools!.getPrompt(this.parseArgs(TOOL_DEFS.get_prompt.schema, args)));
        case 'create_prompt':
          return write(TOOL_DEFS.create_prompt.schema, this.promptTools!.createPrompt.bind(this.promptTools));
        case 'edit_prompt':
          return write(TOOL_DEFS.edit_prompt.schema, this.promptTools!.editPrompt.bind(this.promptTools));
        case 'delete_prompt':
          return write(TOOL_DEFS.delete_prompt.schema, this.promptTools!.deletePrompt.bind(this.promptTools));
        case 'toggle_pin':
          return write(TOOL_DEFS.toggle_pin.schema, this.promptTools!.togglePin.bind(this.promptTools));
        case 'move_prompt':
          return write(TOOL_DEFS.move_prompt.schema, this.promptTools!.movePrompt.bind(this.promptTools));
        case 'search_prompts_fuzzy':
          return this.wrap(() => this.promptTools!.searchPrompts(this.parseArgs(TOOL_DEFS.search_prompts_fuzzy.schema, args)));
        case 'copy_prompt_content':
          return write(TOOL_DEFS.copy_prompt_content.schema, this.promptTools!.copyPromptContent.bind(this.promptTools));

        // ── Version History ────────────────────────────────────────────────
        case 'list_versions':
          return this.wrap(() => this.versionTools!.listVersions(this.parseArgs(TOOL_DEFS.list_versions.schema, args)));
        case 'get_version':
          return this.wrap(() => this.versionTools!.getVersion(this.parseArgs(TOOL_DEFS.get_version.schema, args)));
        case 'apply_version':
          return write(TOOL_DEFS.apply_version.schema, this.versionTools!.applyVersion.bind(this.versionTools));
        case 'delete_version':
          return write(TOOL_DEFS.delete_version.schema, this.versionTools!.deleteVersion.bind(this.versionTools));
        case 'tag_milestone':
          return write(TOOL_DEFS.tag_milestone.schema, this.versionTools!.tagMilestone.bind(this.versionTools));
        case 'rename_milestone':
          return write(TOOL_DEFS.rename_milestone.schema, this.versionTools!.renameMilestone.bind(this.versionTools));
        case 'remove_milestone':
          return write(TOOL_DEFS.remove_milestone.schema, this.versionTools!.removeMilestone.bind(this.versionTools));

        // ── Clipboard History ──────────────────────────────────────────────
        case 'get_clipboard_item':
          if (this.pinned) {
            return toMcpResult(createError(ErrorType.VALIDATION_ERROR, 'Global clipboard unavailable in pinned mode.'));
          }
          return this.wrap(() => this.clipboardTools.getClipboardItem(this.parseArgs(TOOL_DEFS.get_clipboard_item.schema, args)));

        default:
          return {
            content: [{ type: 'text' as const, text: JSON.stringify({ error: `Unknown tool: ${name}` }) }],
            isError: true,
          };
      }
    });

    // 4. Prompts
    this.server.setRequestHandler(ListPromptsRequestSchema, async () => ({
      prompts: PROMPT_DEFS,
    }));

    this.server.setRequestHandler(GetPromptRequestSchema, async (req) => {
      const { name, arguments: args } = req.params;
      switch (name) {
        case 'quickprompt:organize-prompts': {
          return {
            description: PROMPT_DEFS[0].description,
            messages: [
              {
                role: 'user',
                content: {
                  type: 'text',
                  text: [
                    'Please review and organize my QuickPrompt library.',
                    '',
                    'Steps:',
                    '1. Call `list_prompts` to see all prompts.',
                    '2. Identify duplicates or near-duplicates.',
                    '3. Suggest better titles for unclear entries.',
                    '4. Pin high-usage prompts that are not yet pinned.',
                    '5. Provide a summary of recommended changes.',
                  ].join('\n'),
                },
              },
            ],
          };
        }
        case 'quickprompt:version-review': {
          const promptId = args?.promptId ?? '<prompt-id>';
          return {
            description: PROMPT_DEFS[1].description,
            messages: [
              {
                role: 'user',
                content: {
                  type: 'text',
                  text: [
                    `Please review the version history for prompt "${promptId}".`,
                    '',
                    'Steps:',
                    '1. Call `list_versions` to see all versions.',
                    '2. Identify significant changes worthy of milestone tags.',
                    '3. Call `tag_milestone` on important versions.',
                    '4. Suggest which old versions can be safely deleted.',
                    '5. Provide a timeline summary.',
                  ].join('\n'),
                },
              },
            ],
          };
        }
        default:
          throw new Error(`Unknown Prompt: ${name}`);
      }
    });

    // 5. Resources
    this.server.setRequestHandler(ListResourcesRequestSchema, async () => ({
      resources: [CONSOLIDATED_RESOURCE],
    }));

    this.server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
      const { uri } = req.params;
      switch (uri) {
        case 'quickprompt://docs/complete':
          return {
            contents: [{
              uri,
              mimeType: CONSOLIDATED_RESOURCE.mimeType,
              text: CONSOLIDATED_CONTENT,
            }],
          };
        default:
          throw new Error(`Unknown Resource URI: ${uri}`);
      }
    });

    // 6. Roots protocol (listen for workspace path changes from clients)
    this.server.setNotificationHandler(RootsListChangedNotificationSchema, () => this.refreshRoots());
  }

  // Clear immediately on a session switch. An older response must not resurrect
  // the previous worktree while another roots/list request is in flight.
  private rootsRequest = 0;
  private async refreshRoots(): Promise<void> {
    if (this.pinned) { return; }
    const request = ++this.rootsRequest;
    this.clearRoots();
    try {
      const { roots } = await this.server.listRoots();
      if (request === this.rootsRequest) { this.updateWorkspaceFromRoots(roots); }
    } catch {
      this.log('warning', 'Cannot resolve client roots');
    }
  }

  // ── Connect ──────────────────────────────────────────────────────────────────

  async connect(transport: Transport): Promise<void> {
    this.server.oninitialized = async () => {
      const clientCapabilities = this.server.getClientCapabilities();
      const clientVersion = this.server.getClientVersion();
      this.log('info', `Client connected: ${clientVersion?.name ?? '<unknown>'} ${clientVersion?.version ?? ''}`);

      if (clientCapabilities?.roots) {
        await this.refreshRoots();
      } else {
        this.log('notice', 'Client does not support MCP Roots protocol');
        const workspaceRoot = this.getWorkspaceRoot();
        if (!workspaceRoot) {
          this.log('error', 'Error: cannot obtain workspace path. Please specify one via command-line arguments, or use a client that supports MCP Roots.');
        } else {
          this.log('info', `Using command-line specified workspace: ${path.basename(workspaceRoot)}`);
        }
      }
    };

    await this.server.connect(transport);
  }
}

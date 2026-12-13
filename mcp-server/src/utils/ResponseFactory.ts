/**
 * Response factory utilities for consistent MCP tool responses.
 */

import type { ToolResponse, ErrorType } from '../types.js';

export function createSuccess<T>(data: T, message?: string): ToolResponse<T> {
    return {
        success: true as const,
        data,
        ...(message && { message }),
    };
}

export function createError(errorType: ErrorType, message: string, details?: unknown): ToolResponse<never> {
    return {
        success: false as const,
        error: errorType,
        message,
        ...(details !== undefined && { details }),
    };
}

export function createWarning<T>(data: T, message: string): ToolResponse<T> {
    return {
        success: true as const,
        data,
        message,
        warning: true,
    };
}

/**
 * Format a ToolResponse into MCP CallToolResult content.
 */
export function toMcpResult(response: ToolResponse<unknown>): { content: Array<{ type: 'text'; text: string }>; isError?: boolean } {
    const text = JSON.stringify(response, null, 2);
    return {
        content: [{ type: 'text' as const, text }],
        ...(response.success === false && { isError: true }),
    };
}

/**
 * Sanitize an error before it is sent back to the MCP client as a tool error message.
 * Node fs errors (EACCES/ENOSPC/EISDIR/...) embed the full absolute file path in
 * `error.message`; those are collapsed to just the error code. Other errors (e.g.
 * business-logic messages like "Prompt not found: X") are passed through unchanged.
 */
export function sanitizeErrorForClient(error: unknown): string {
  const fsErrorCode = error instanceof Error && 'code' in error
    ? (error as NodeJS.ErrnoException).code
    : undefined;
  if (fsErrorCode) {
    return `File system error (${fsErrorCode})`;
  }
  return error instanceof Error ? error.message : String(error);
}

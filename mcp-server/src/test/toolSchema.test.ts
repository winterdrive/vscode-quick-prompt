import { z } from 'zod';
import { zodToJsonSchema } from '../utils/zodToJsonSchema.js';

it('retains MCP input types, enums and optional fields with Zod 4', () => {
    const schema = zodToJsonSchema({
        title: z.string(), pinned: z.boolean().optional(), index: z.number(),
        direction: z.enum(['up', 'down']), workspaceId: z.string().optional()
    });
    expect(schema).toMatchObject({
        type: 'object',
        properties: {
            title: { type: 'string' }, pinned: { type: 'boolean' }, index: { type: 'number' },
            direction: { type: 'string', enum: ['up', 'down'] }, workspaceId: { type: 'string' }
        },
        required: ['title', 'index', 'direction']
    });
});

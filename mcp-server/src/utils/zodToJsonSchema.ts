import { z } from 'zod';

// The tool list describes client input. Zod 4 no longer exposes v3's _def.typeName.
export function zodToJsonSchema(shape: z.ZodRawShape): Record<string, unknown> {
    return z.toJSONSchema(z.object(shape), { target: 'draft-7', io: 'input' });
}

import { createHash } from 'node:crypto';
import { z } from 'zod';
import { ToolSchema, type Tool as McpTool } from '@modelcontextprotocol/sdk/types.js';
import type { Tool } from './tools.js';

type Schema = z.core.JSONSchema.JSONSchema;

// Clients that build function signatures from root properties otherwise see only
// idempotencyKey for discriminated unions. The original Zod schema still validates
// the complete argument combination in invoke(), before any proposal is prepared.
function objectSignature(variants: Schema[]): Schema {
  const tag = ['action', 'kind'].find((key) =>
    variants.every((v) => {
      const field = v.properties?.[key];
      return typeof field === 'object' && typeof field.const === 'string';
    }),
  );
  if (!tag) throw new Error('Expected an MCP action or kind discriminator');
  const labels = variants.map((v) => (v.properties![tag] as Schema).const as string);
  const keys = new Set(variants.flatMap((v) => Object.keys(v.properties!)));
  const properties: Record<string, Schema> = { [tag]: { type: 'string', enum: labels } };
  const required = [tag];
  keys.delete(tag);
  for (const key of keys) {
    const options = variants.flatMap((v, i) => {
      const field = v.properties![key];
      return typeof field === 'object' ? [{ field, label: labels[i] }] : [];
    });
    const same = options.every(
      ({ field }) => JSON.stringify(field) === JSON.stringify(options[0].field),
    );
    properties[key] = same
      ? { ...options[0].field }
      : {
          anyOf: options.map(({ field, label }) => ({ ...field, title: tag + ' = ' + label })),
        };
    if (variants.every((v) => v.required?.includes(key))) required.push(key);
    else {
      const needs = labels.filter((_, i) => variants[i].required?.includes(key));
      if (needs.length)
        properties[key].description = 'Required for ' + tag + ' ' + needs.join(', ') + '.';
    }
  }
  return { type: 'object', properties, required, additionalProperties: false };
}

function describe(tool: Tool): McpTool {
  const schema = z.toJSONSchema(tool.schema, {
    io: 'input',
    unrepresentable: 'any',
    override({ jsonSchema }) {
      // Zod repeats long regular expressions for standard formats across the catalogue.
      if (['uuid', 'date', 'date-time'].includes(jsonSchema.format as string))
        delete jsonSchema.pattern;
    },
  });
  delete schema.$schema;
  const input = schema.oneOf ? objectSignature(schema.oneOf) : schema;
  if (tool.prepare) {
    input.properties = { ...input.properties, idempotencyKey: { type: 'string', format: 'uuid' } };
    input.required = [...(input.required ?? []), 'idempotencyKey'];
  }
  return ToolSchema.parse({
    name: tool.name,
    description:
      tool.description + (tool.prepare ? ' Returns a confirmation link for the staff member.' : ''),
    inputSchema: { ...input, type: 'object' as const },
    outputSchema: { type: 'object', properties: { data: {} }, required: ['data'] },
    annotations: { readOnlyHint: !tool.prepare, openWorldHint: false },
  });
}

function entry(definition: McpTool) {
  return {
    definition,
    hash: createHash('sha256').update(JSON.stringify(definition)).digest('hex'),
  };
}
const status = entry({
  name: 'get_command_status',
  description: 'Read the outcome of an action on this grant.',
  inputSchema: {
    type: 'object',
    properties: { commandId: { type: 'string', format: 'uuid' } },
    required: ['commandId'],
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
});

// Cache only immutable definitions. Membership must be recomputed for each grant.
const definitions = new WeakMap<Tool, ReturnType<typeof entry>>();
export function catalogue(allowed: Tool[]) {
  const entries = allowed.map((tool) => {
    let cached = definitions.get(tool);
    if (!cached) {
      cached = entry(describe(tool));
      definitions.set(tool, cached);
    }
    return cached;
  });
  entries.push(status);
  entries.sort((a, b) =>
    a.definition.name < b.definition.name ? -1 : a.definition.name > b.definition.name ? 1 : 0,
  );
  const revision = createHash('sha256')
    .update(entries.map((e) => e.hash).join(''))
    .digest('hex')
    .slice(0, 16);
  return { tools: entries.map((e) => e.definition), revision };
}

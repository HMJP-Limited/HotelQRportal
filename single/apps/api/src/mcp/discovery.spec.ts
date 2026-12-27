import { describe, it, expect } from 'vitest';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
import { z } from 'zod';
import { groups, type McpAccess } from './access.js';
import { catalogue } from './discovery.js';
import { toolsFor } from './tools.js';

function access(role: string, scopes: string[] = [...groups]) {
  return { actor: { roles: [{ role }] }, groups: scopes, grant: { outletId: null } } as McpAccess;
}

describe('Staff MCP discovery', () => {
  const owner = toolsFor(access('group_admin'));
  const { tools, revision } = catalogue(owner);
  const validator = new AjvJsonSchemaValidator();
  it('publishes the complete grant as named object signatures with valid schemas', () => {
    const names = tools.map((t) => t.name);
    expect(names).toEqual([...owner.map((t) => t.name), 'get_command_status'].sort());
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBeGreaterThanOrEqual(142);
    for (const tool of tools) {
      const input = tool.inputSchema;
      expect(input.type).toBe('object');
      expect(input.properties).toBeDefined();
      for (const combination of ['anyOf', 'oneOf', 'allOf'])
        expect(input[combination]).toBeUndefined();
      for (const key of input.required ?? []) expect(input.properties).toHaveProperty(key);
      expect(typeof tool.annotations?.readOnlyHint).toBe('boolean');
      if (!tool.annotations?.readOnlyHint) expect(input.required).toContain('idempotencyKey');
      expect(validator.getValidator(input)).toBeTypeOf('function');
    }
  });
  it('exposes variant arguments, preserves strict validation and requires the write key', () => {
    const edit = tools.find((t) => t.name === 'prepare_destination_update')!;
    const preview = tools.find((t) => t.name === 'preview_destination_changes')!;
    const args = {
      kind: 'outlet',
      id: '2da214c8-0a30-45d5-b50a-192fd6c65ec8',
      changes: { leadTimeMinutes: 22 },
    };
    expect(validator.getValidator(preview.inputSchema)(args).valid).toBe(true);
    const validate = validator.getValidator(edit.inputSchema);
    expect(validate(args).valid).toBe(false);
    expect(validate({ ...args, idempotencyKey: args.id }).valid).toBe(true);
    expect(validate({ ...args, idempotencyKey: args.id, kind: 'unknown' }).valid).toBe(false);
    const tool = owner.find((t) => t.name === edit.name)!;
    expect(tool.schema.safeParse({ ...args, kind: 'table' }).success).toBe(false);
  });
  it('detects schema edits, role changes and reduced scopes without caching another grant', () => {
    expect(catalogue([...owner].reverse()).revision).toBe(revision);
    const updated = owner.map((t) =>
      t.name === 'list_outlets' ? { ...t, schema: z.object({ changed: z.string() }) } : t,
    );
    expect(catalogue(updated).revision).not.toBe(revision);
    const waiter = catalogue(toolsFor(access('waiter', ['identity'])));
    expect(waiter.revision).not.toBe(revision);
    expect(waiter.tools.map((t) => t.name)).not.toContain('preview_order_reassignment');
    expect(catalogue(owner).revision).toBe(revision);
  });
});

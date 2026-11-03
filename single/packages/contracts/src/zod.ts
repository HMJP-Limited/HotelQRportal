import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';

// Zod 4 attaches extension methods when schemas are constructed.
extendZodWithOpenApi(z);
export { z };

/** Keep PATCH semantics: omitted fields never acquire create-time defaults. */
export function partialWithoutDefaults<Shape extends z.ZodRawShape>(schema: z.ZodObject<Shape>) {
  const stripDefault = (field: z.core.$ZodType): z.core.$ZodType => {
    if (field instanceof z.ZodDefault || field instanceof z.ZodPrefault)
      return stripDefault(field.unwrap());
    if (field instanceof z.ZodOptional) return z.optional(stripDefault(field.unwrap()));
    if (field instanceof z.ZodNullable) return z.nullable(stripDefault(field.unwrap()));
    return field;
  };
  const shape = Object.fromEntries(
    Object.entries(schema.shape).map(([key, field]) => [key, stripDefault(field as z.ZodType)]),
  ) as unknown as Shape;
  return z.object(shape).partial();
}

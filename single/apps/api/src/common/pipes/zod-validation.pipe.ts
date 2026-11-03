import { PipeTransform, BadRequestException } from '@nestjs/common';
import { ZodSchema, ZodError } from 'zod';

/**
 * Validates request payloads against a zod schema from @hotelqr/contracts.
 * Used via @UsePipes(new ZodValidationPipe(SomeSchema)) or per-param with @Body(new ZodValidationPipe(S)).
 */
export class ZodValidationPipe implements PipeTransform {
  constructor(private schema: ZodSchema) {}

  transform(value: unknown) {
    // Bound work before entering Zod 3, which accumulates an issue for every bad
    // collection item even when the schema has .max(). Avoid recursive traversal.
    const pending: Array<{ value: unknown; depth: number }> = [{ value, depth: 0 }];
    let nodes = 0;
    while (pending.length) {
      const current = pending.pop()!;
      if (++nodes > 10_000 || current.depth > 32) this.tooComplex();
      if (current.value && typeof current.value === 'object') {
        if (Array.isArray(current.value) && current.value.length > 1_000) this.tooComplex();
        const keys = Object.keys(current.value);
        if (keys.length > 1_000) this.tooComplex();
        for (const key of keys)
          pending.push({
            value: (current.value as Record<string, unknown>)[key],
            depth: current.depth + 1,
          });
      }
    }
    try {
      return this.schema.parse(value);
    } catch (err) {
      if (err instanceof ZodError) {
        throw new BadRequestException({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Request validation failed',
            details: err.errors.slice(0, 20).map((e) => ({
              path: e.path.join('.'),
              message: e.message,
            })),
          },
        });
      }
      throw err;
    }
  }

  private tooComplex(): never {
    throw new BadRequestException({
      error: {
        code: 'PAYLOAD_TOO_COMPLEX',
        message: 'Request nesting or collection size exceeds the supported limit',
      },
    });
  }
}

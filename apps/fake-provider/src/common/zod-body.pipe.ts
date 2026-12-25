import { BadRequestException, type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/** Checks a request body against a Zod schema and answers 400 if it is wrong. */
export class ZodBodyPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(body: unknown): T {
    const result = this.schema.safeParse(body);
    if (!result.success) {
      throw new BadRequestException({
        message: 'Invalid request body',
        problems: result.error.issues.map(({ path, message }) => ({
          field: path.join('.'),
          message,
        })),
      });
    }
    return result.data;
  }
}

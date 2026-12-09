import { z } from 'zod';

/** The one error shape every API route returns. */
export const errorResponseSchema = z
  .object({
    code: z.string().meta({ example: 'NOT_FOUND' }),
    message: z.string().meta({ example: 'Route not found' }),
    details: z.unknown().optional(),
  })
  .meta({ id: 'ErrorResponse' });

export type ErrorResponse = z.infer<typeof errorResponseSchema>;

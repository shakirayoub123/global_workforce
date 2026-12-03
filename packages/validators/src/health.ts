import { z } from 'zod';

/** Response body of `GET /api/v1/health`. */
export const healthResponseSchema = z
  .object({
    status: z.literal('ok'),
    time: z.iso.datetime(),
  })
  .meta({ id: 'HealthResponse' });

export type HealthResponse = z.infer<typeof healthResponseSchema>;

import { z } from 'zod';

/** What the admin sees on the worker's detail page: has-link, lifetime, last use. */
export const workerSignInLinkSchema = z
  .object({
    hasLink: z.boolean(),
    createdAt: z.iso.datetime().nullable(),
    expiresAt: z.iso.datetime().nullable(),
    lastUsedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'WorkerSignInLink' });

export type WorkerSignInLink = z.infer<typeof workerSignInLinkSchema>;

/**
 * The response from creating (or rotating) a link. The `token` field is the
 * ONLY place the raw token is ever returned — the server stores only its hash.
 */
export const workerSignInLinkCreatedSchema = workerSignInLinkSchema
  .extend({
    token: z.string(),
  })
  .meta({ id: 'WorkerSignInLinkCreated' });

export type WorkerSignInLinkCreated = z.infer<typeof workerSignInLinkCreatedSchema>;

/** Body of `POST /api/v1/auth/worker-link/consume`. */
export const consumeWorkerLinkRequestSchema = z
  .object({ token: z.string().min(16).max(128) })
  .meta({ id: 'ConsumeWorkerLinkRequest' });

export type ConsumeWorkerLinkRequest = z.infer<typeof consumeWorkerLinkRequestSchema>;

/**
 * Successful consume response. Enough for the worker home to render without a
 * second round-trip to `/me`; attendance and other data still come from the
 * per-endpoint fetches with the `wf_worker` cookie.
 */
export const consumeWorkerLinkResponseSchema = z
  .object({
    membershipId: z.uuid(),
    companyId: z.uuid(),
    companyName: z.string(),
    companySlug: z.string(),
    name: z.string(),
    employeeCode: z.string(),
  })
  .meta({ id: 'ConsumeWorkerLinkResponse' });

export type ConsumeWorkerLinkResponse = z.infer<typeof consumeWorkerLinkResponseSchema>;

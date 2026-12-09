import { z } from 'zod';

/**
 * Presigned uploads (plan §4.6): the client asks for an upload URL, sends the file
 * straight to storage (R2 in production), then passes only the returned `key` to
 * the endpoint that uses the file.
 */

/** Largest file accepted, in bytes (10 MiB). Checked on request and again after upload. */
export const UPLOAD_MAX_BYTES = 10 * 1024 * 1024;

/** What the upload is for. Decides who may upload, which files, and where the key lives. */
export const uploadPurposeSchema = z.enum(['worker_document', 'selfie']);
export type UploadPurpose = z.infer<typeof uploadPurposeSchema>;

/** Largest selfie accepted (2 MiB). The worker screen shrinks photos to ~100 KB before sending. */
export const SELFIE_MAX_BYTES = 2 * 1024 * 1024;

/** Selfies are photos only. */
export const selfieContentTypeSchema = z.enum(['image/jpeg', 'image/png', 'image/webp']);
export type SelfieContentType = z.infer<typeof selfieContentTypeSchema>;

/** File types accepted for documents: photos of a card, or a scanned PDF. */
export const documentContentTypeSchema = z.enum([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);
export type DocumentContentType = z.infer<typeof documentContentTypeSchema>;

export const createUploadRequestSchema = z
  .object({
    purpose: uploadPurposeSchema,
    contentType: documentContentTypeSchema,
    /** File size in bytes, as the client sees it. Re-checked once the file is stored. */
    size: z.number().int().min(1).max(UPLOAD_MAX_BYTES, 'Files can be at most 10 MB'),
  })
  .meta({ id: 'CreateUploadRequest' });

export type CreateUploadRequest = z.infer<typeof createUploadRequestSchema>;

export const createUploadResponseSchema = z
  .object({
    /** Pass this to the endpoint that uses the file (e.g. `fileKey` on a document). */
    key: z.string(),
    /** Send the file body here with `method` and `headers`. */
    uploadUrl: z.url(),
    method: z.literal('PUT'),
    headers: z.record(z.string(), z.string()),
    expiresAt: z.iso.datetime(),
  })
  .meta({ id: 'CreateUploadResponse' });

export type CreateUploadResponse = z.infer<typeof createUploadResponseSchema>;

/** A short-lived link to read a stored file (plan §10: signed, expiring URLs). */
export const signedUrlResponseSchema = z
  .object({ url: z.url(), expiresAt: z.iso.datetime() })
  .meta({ id: 'SignedUrl' });

export type SignedUrlResponse = z.infer<typeof signedUrlResponseSchema>;

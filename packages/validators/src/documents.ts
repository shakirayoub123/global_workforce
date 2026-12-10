import { z } from 'zod';
import { documentContentTypeSchema } from './uploads.ts';

/** KYC and other worker documents (plan §5 `documents`, §6.5). */
export const workerDocumentTypeSchema = z.enum([
  'aadhaar',
  'pan',
  'voter_id',
  'driving_licence',
  'passport',
  'bank_passbook',
  'police_verification',
  'medical_certificate',
  'other',
]);
export type WorkerDocumentType = z.infer<typeof workerDocumentTypeSchema>;

/** A document counts as "expiring soon" this many days before its expiry date. */
export const DOCUMENT_EXPIRING_SOON_DAYS = 30;

/**
 * Computed from `expiresOn` and today's date in the company's time zone.
 * `none`: the document has no expiry date.
 */
export const workerDocumentStatusSchema = z.enum(['valid', 'expiring_soon', 'expired', 'none']);
export type WorkerDocumentStatus = z.infer<typeof workerDocumentStatusSchema>;

export const workerDocumentSchema = z
  .object({
    id: z.uuid(),
    /** Membership id of the worker the document belongs to. */
    workerId: z.uuid(),
    type: workerDocumentTypeSchema,
    /** Admin's name for the document; required when `type` is `other`. */
    label: z.string().nullable(),
    fileName: z.string(),
    contentType: documentContentTypeSchema,
    sizeBytes: z.number().int(),
    expiresOn: z.iso.date().nullable(),
    status: workerDocumentStatusSchema,
    uploadedAt: z.iso.datetime(),
    uploadedByName: z.string().nullable(),
  })
  .meta({ id: 'WorkerDocument' });

export type WorkerDocument = z.infer<typeof workerDocumentSchema>;

export const workerDocumentListResponseSchema = z
  .object({ items: z.array(workerDocumentSchema) })
  .meta({ id: 'WorkerDocumentList' });

/**
 * Admin attaches an uploaded file to a worker. `fileKey` comes from `POST /uploads`
 * with purpose `worker_document`; the server checks the file exists and its type and size.
 */
export const createWorkerDocumentRequestSchema = z
  .object({
    type: workerDocumentTypeSchema,
    label: z.string().trim().min(1).max(80).nullable().optional(),
    fileKey: z.string().min(1).max(300),
    fileName: z.string().trim().min(1).max(200),
    expiresOn: z.iso.date().nullable().optional(),
  })
  .refine((v) => v.type !== 'other' || !!v.label, {
    message: 'Give the document a name',
    path: ['label'],
  })
  .meta({ id: 'CreateWorkerDocumentRequest' });

export type CreateWorkerDocumentRequest = z.infer<typeof createWorkerDocumentRequestSchema>;

export const workerDocumentIdParamsSchema = z.object({
  id: z.uuid().meta({ param: { name: 'id', in: 'path' }, description: 'Membership id' }),
  documentId: z.uuid().meta({ param: { name: 'documentId', in: 'path' } }),
});

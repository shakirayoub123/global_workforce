import { date, index, integer, pgEnum, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';
import { id, tenantPolicy, timestamps } from './_shared.ts';
import { companies } from './companies.ts';
import { memberships } from './memberships.ts';
import { users } from './users.ts';

/** Kinds of worker document (plan §6.5). Keep in step with `workerDocumentTypeSchema`. */
export const documentType = pgEnum('document_type', [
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

/**
 * A worker's KYC or other document (plan §5). The file lives in object storage
 * under `file_key`; this row holds what we know about it. ID numbers are not
 * stored (see DECISIONS D-108). Soft-deleted only; the object stays in storage.
 */
export const documents = pgTable(
  'documents',
  {
    id: id(),
    companyId: uuid()
      .notNull()
      .references(() => companies.id),
    /** The worker's membership. */
    membershipId: uuid()
      .notNull()
      .references(() => memberships.id),
    type: documentType().notNull(),
    /** Admin's name for the document; required for type `other`. */
    label: text(),
    /** Object storage key, from POST /uploads. */
    fileKey: text().notNull(),
    /** Original file name, for display and downloads. */
    fileName: text().notNull(),
    contentType: text().notNull(),
    sizeBytes: integer().notNull(),
    /** Last valid day, in the company's calendar. */
    expiresOn: date(),
    uploadedBy: uuid()
      .notNull()
      .references(() => users.id),
    ...timestamps,
  },
  (t) => [
    unique('documents_file_key_key').on(t.fileKey),
    index('documents_company_member_idx').on(t.companyId, t.membershipId),
    index('documents_company_expires_idx').on(t.companyId, t.expiresOn),
    tenantPolicy(t.companyId),
  ],
);

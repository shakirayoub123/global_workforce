import {
  and,
  companies,
  desc,
  documents,
  eq,
  isNull,
  users,
  withTenant,
  type Tx,
} from '@workforce/db';
import {
  DOCUMENT_EXPIRING_SOON_DAYS,
  documentContentTypeSchema,
  UPLOAD_MAX_BYTES,
  type CreateWorkerDocumentRequest,
  type SignedUrlResponse,
  type WorkerDocument,
  type WorkerDocumentStatus,
} from '@workforce/validators';
import { db } from '../../../lib/db.ts';
import { ApiError, ErrorCode } from '../../../lib/errors.ts';
import { isSafeKey, storage } from '../../../lib/storage.ts';
import type { Tenant } from '../../../lib/tenant.ts';
import { uploadKeyPrefix } from '../../uploads/service.ts';
import { findWorker } from '../service.ts';

/** How long a document view link stays valid (plan §10: signed, expiring URLs). */
const VIEW_URL_TTL_SECONDS = 5 * 60;

const isUniqueViolation = (error: unknown) =>
  (error as { cause?: { code?: string } } | null)?.cause?.code === '23505';

const documentColumns = {
  id: documents.id,
  membershipId: documents.membershipId,
  type: documents.type,
  label: documents.label,
  fileKey: documents.fileKey,
  fileName: documents.fileName,
  contentType: documents.contentType,
  sizeBytes: documents.sizeBytes,
  expiresOn: documents.expiresOn,
  createdAt: documents.createdAt,
  uploadedByName: users.name,
};

type DocumentRow = {
  id: string;
  membershipId: string;
  type: WorkerDocument['type'];
  label: string | null;
  fileKey: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  expiresOn: string | null;
  createdAt: Date;
  uploadedByName: string | null;
};

/** Today's date (YYYY-MM-DD) in the company's time zone. */
async function companyToday(tx: Tx, companyId: string): Promise<string> {
  const [company] = await tx
    .select({ timezone: companies.timezone })
    .from(companies)
    .where(eq(companies.id, companyId));
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: company?.timezone ?? 'UTC' }).format(
    new Date(),
  );
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** `expired` after the expiry day, `expiring_soon` within DOCUMENT_EXPIRING_SOON_DAYS of it. */
export function documentStatus(expiresOn: string | null, today: string): WorkerDocumentStatus {
  if (!expiresOn) return 'none';
  if (expiresOn < today) return 'expired';
  if (expiresOn <= addDays(today, DOCUMENT_EXPIRING_SOON_DAYS)) return 'expiring_soon';
  return 'valid';
}

function toDocument(row: DocumentRow, today: string): WorkerDocument {
  return {
    id: row.id,
    workerId: row.membershipId,
    type: row.type,
    label: row.label,
    fileName: row.fileName,
    contentType: documentContentTypeSchema.parse(row.contentType),
    sizeBytes: row.sizeBytes,
    expiresOn: row.expiresOn,
    status: documentStatus(row.expiresOn, today),
    uploadedAt: row.createdAt.toISOString(),
    uploadedByName: row.uploadedByName,
  };
}

function selectDocuments(tx: Tx, workerId: string) {
  return tx
    .select(documentColumns)
    .from(documents)
    .leftJoin(users, eq(users.id, documents.uploadedBy))
    .where(and(eq(documents.membershipId, workerId), isNull(documents.deletedAt)))
    .$dynamic();
}

async function findDocument(tx: Tx, workerId: string, documentId: string): Promise<DocumentRow> {
  const [row] = await selectDocuments(tx, workerId).where(
    and(
      eq(documents.id, documentId),
      eq(documents.membershipId, workerId),
      isNull(documents.deletedAt),
    ),
  );
  if (!row) throw new ApiError(404, ErrorCode.NOT_FOUND, 'Document not found');
  return row;
}

/** A worker's documents, newest first. */
export async function listWorkerDocuments(
  tenant: Tenant,
  workerId: string,
): Promise<WorkerDocument[]> {
  return withTenant(db, tenant.companyId, async (tx) => {
    await findWorker(tx, workerId);
    const [rows, today] = await Promise.all([
      selectDocuments(tx, workerId).orderBy(desc(documents.createdAt)),
      companyToday(tx, tenant.companyId),
    ]);
    return rows.map((row) => toDocument(row, today));
  });
}

/**
 * Admin attaches an uploaded file to a worker. The key must come from `POST /uploads`
 * for this company (its prefix says so), and the file must be in storage with an
 * accepted type and size: the client's word for either is not trusted.
 */
export async function createWorkerDocument(
  tenant: Tenant,
  actingUserId: string,
  workerId: string,
  request: CreateWorkerDocumentRequest,
): Promise<WorkerDocument> {
  const { fileKey } = request;
  if (
    !isSafeKey(fileKey) ||
    !fileKey.startsWith(uploadKeyPrefix(tenant.companyId, 'worker_document'))
  ) {
    throw new ApiError(422, 'INVALID_FILE_KEY', 'This file was not uploaded for a worker document');
  }

  // Check the worker first, so a wrong id is a 404 rather than a storage round-trip.
  await withTenant(db, tenant.companyId, (tx) => findWorker(tx, workerId));

  const stored = await storage.stat(fileKey);
  if (!stored) {
    throw new ApiError(422, 'FILE_NOT_UPLOADED', 'The file has not finished uploading');
  }
  if (stored.size > UPLOAD_MAX_BYTES) {
    throw new ApiError(422, 'FILE_TOO_LARGE', 'Files can be at most 10 MB');
  }
  const contentType = documentContentTypeSchema.safeParse(
    stored.contentType?.split(';')[0]?.trim().toLowerCase(),
  );
  if (!contentType.success) {
    throw new ApiError(422, 'UNSUPPORTED_FILE_TYPE', 'Upload a JPEG, PNG, WebP or PDF file');
  }

  return withTenant(db, tenant.companyId, async (tx) => {
    await findWorker(tx, workerId);
    let id: string;
    try {
      const [inserted] = await tx
        .insert(documents)
        .values({
          companyId: tenant.companyId,
          membershipId: workerId,
          type: request.type,
          label: request.label ?? null,
          fileKey,
          fileName: request.fileName,
          contentType: contentType.data,
          sizeBytes: stored.size,
          expiresOn: request.expiresOn ?? null,
          uploadedBy: actingUserId,
        })
        .returning({ id: documents.id });
      id = inserted!.id;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError(409, 'FILE_ALREADY_USED', 'This file is already attached to a document');
      }
      throw error;
    }
    const [row, today] = await Promise.all([
      findDocument(tx, workerId, id),
      companyToday(tx, tenant.companyId),
    ]);
    return toDocument(row, today);
  });
}

/** A short-lived link to view or download the file. */
export async function getWorkerDocumentUrl(
  tenant: Tenant,
  workerId: string,
  documentId: string,
): Promise<SignedUrlResponse> {
  const row = await withTenant(db, tenant.companyId, (tx) =>
    findDocument(tx, workerId, documentId),
  );
  const { url, expiresAt } = storage.presignGet(row.fileKey, VIEW_URL_TTL_SECONDS, row.fileName);
  return { url, expiresAt: expiresAt.toISOString() };
}

/** Soft delete. The stored file stays (business rows are never hard-deleted). */
export async function deleteWorkerDocument(
  tenant: Tenant,
  workerId: string,
  documentId: string,
): Promise<void> {
  await withTenant(db, tenant.companyId, async (tx) => {
    await findDocument(tx, workerId, documentId);
    await tx.update(documents).set({ deletedAt: new Date() }).where(eq(documents.id, documentId));
  });
}

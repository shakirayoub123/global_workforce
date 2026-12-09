import { newId } from '@workforce/db';
import type {
  CreateUploadRequest,
  CreateUploadResponse,
  DocumentContentType,
  UploadPurpose,
} from '@workforce/validators';
import { ApiError, ErrorCode } from '../../lib/errors.ts';
import { storage } from '../../lib/storage.ts';
import type { Tenant } from '../../lib/tenant.ts';

/** How long an upload URL stays valid. Long enough for a slow 3G upload of 10 MB. */
const UPLOAD_URL_TTL_SECONDS = 15 * 60;

/** Folder per purpose, under the company's prefix. */
const PURPOSE_FOLDER: Record<UploadPurpose, string> = {
  worker_document: 'worker-documents',
};

/** Roles that may upload for each purpose. */
const PURPOSE_ROLES: Record<UploadPurpose, readonly Tenant['role'][]> = {
  worker_document: ['admin'],
};

const EXTENSION: Record<DocumentContentType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

/** `companies/<companyId>/<folder>/` — every key for a company and purpose starts with this. */
export function uploadKeyPrefix(companyId: string, purpose: UploadPurpose): string {
  return `companies/${companyId}/${PURPOSE_FOLDER[purpose]}/`;
}

/**
 * Hands out a presigned URL for one file (plan §4.6). The key is generated here and
 * starts with the company's prefix, so the endpoint that later receives it can check
 * it belongs to this company and purpose without a table of pending uploads.
 */
export function createUpload(tenant: Tenant, request: CreateUploadRequest): CreateUploadResponse {
  if (!PURPOSE_ROLES[request.purpose].includes(tenant.role)) {
    throw new ApiError(403, ErrorCode.FORBIDDEN, "Your role can't upload these files");
  }
  const now = new Date();
  const month = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const key = `${uploadKeyPrefix(tenant.companyId, request.purpose)}${month}/${newId()}.${EXTENSION[request.contentType]}`;
  const { url, expiresAt } = storage.presignPut(key, UPLOAD_URL_TTL_SECONDS);
  return {
    key,
    uploadUrl: url,
    method: 'PUT',
    headers: { 'Content-Type': request.contentType },
    expiresAt: expiresAt.toISOString(),
  };
}

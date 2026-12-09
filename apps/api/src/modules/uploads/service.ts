import { newId } from '@workforce/db';
import {
  SELFIE_MAX_BYTES,
  selfieContentTypeSchema,
  UPLOAD_MAX_BYTES,
  type CreateUploadRequest,
  type CreateUploadResponse,
  type DocumentContentType,
  type UploadPurpose,
} from '@workforce/validators';
import { ApiError, ErrorCode } from '../../lib/errors.ts';
import { storage } from '../../lib/storage.ts';
import type { Tenant } from '../../lib/tenant.ts';

/** How long an upload URL stays valid. Long enough for a slow 3G upload of 10 MB. */
const UPLOAD_URL_TTL_SECONDS = 15 * 60;

type PurposeRules = {
  /** Folder under the company's prefix. */
  folder: string;
  /** Roles that may upload. */
  roles: readonly Tenant['role'][];
  /** File types accepted. */
  contentTypes: readonly string[];
  maxBytes: number;
  /** Keys sit under the uploader's user id, so only they can use the file. */
  perUser: boolean;
};

export const PURPOSES: Record<UploadPurpose, PurposeRules> = {
  worker_document: {
    folder: 'worker-documents',
    roles: ['admin'],
    contentTypes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
    maxBytes: UPLOAD_MAX_BYTES,
    perUser: false,
  },
  selfie: {
    folder: 'selfies',
    roles: ['worker'],
    contentTypes: selfieContentTypeSchema.options,
    maxBytes: SELFIE_MAX_BYTES,
    perUser: true,
  },
};

const EXTENSION: Record<DocumentContentType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

/**
 * Every key for a company and purpose starts with `companies/<companyId>/<folder>/`,
 * followed by `<userId>/` for per-user purposes such as selfies.
 */
export function uploadKeyPrefix(
  companyId: string,
  purpose: UploadPurpose,
  userId?: string,
): string {
  const base = `companies/${companyId}/${PURPOSES[purpose].folder}/`;
  if (!PURPOSES[purpose].perUser) return base;
  if (!userId) throw new Error(`Upload purpose ${purpose} needs a user id`);
  return `${base}${userId}/`;
}

/**
 * Hands out a presigned URL for one file (plan §4.6). The key is generated here and
 * starts with the company's prefix (and the user's, for selfies), so the endpoint that
 * later receives it can check it belongs to this company, purpose and person without a
 * table of pending uploads.
 */
export function createUpload(
  tenant: Tenant,
  userId: string,
  request: CreateUploadRequest,
): CreateUploadResponse {
  const rules = PURPOSES[request.purpose];
  if (!rules.roles.includes(tenant.role)) {
    throw new ApiError(403, ErrorCode.FORBIDDEN, "Your role can't upload these files");
  }
  if (!rules.contentTypes.includes(request.contentType)) {
    throw new ApiError(422, 'UNSUPPORTED_FILE_TYPE', 'This kind of file is not accepted here');
  }
  if (request.size > rules.maxBytes) {
    throw new ApiError(
      422,
      'FILE_TOO_LARGE',
      `Files can be at most ${rules.maxBytes / (1024 * 1024)} MB`,
    );
  }
  const now = new Date();
  const month = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const prefix = uploadKeyPrefix(tenant.companyId, request.purpose, userId);
  const key = `${prefix}${month}/${newId()}.${EXTENSION[request.contentType]}`;
  const { url, expiresAt } = storage.presignPut(key, UPLOAD_URL_TTL_SECONDS);
  return {
    key,
    uploadUrl: url,
    method: 'PUT',
    headers: { 'Content-Type': request.contentType },
    expiresAt: expiresAt.toISOString(),
  };
}

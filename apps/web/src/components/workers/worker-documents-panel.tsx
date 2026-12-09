'use client';

import {
  documentContentTypeSchema,
  UPLOAD_MAX_BYTES,
  type WorkerDocument,
  type WorkerDocumentType,
} from '@workforce/validators';
import { ExternalLink, FileText, Plus, Trash2, Upload } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { FormError } from '@/components/auth/form-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';

const TYPE_LABELS: Record<WorkerDocumentType, string> = {
  aadhaar: 'Aadhaar card',
  pan: 'PAN card',
  voter_id: 'Voter ID',
  driving_licence: 'Driving licence',
  passport: 'Passport',
  bank_passbook: 'Bank passbook',
  police_verification: 'Police verification',
  medical_certificate: 'Medical certificate',
  other: 'Other',
};

const ACCEPT = documentContentTypeSchema.options.join(',');

const dateFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC', // expiry dates are calendar dates, not instants
});
const formatDate = (isoDate: string) => dateFormat.format(new Date(`${isoDate}T00:00:00Z`));

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const documentTitle = (d: WorkerDocument) =>
  d.type === 'other' ? (d.label ?? 'Document') : TYPE_LABELS[d.type];

function ExpiryLine({ doc }: { doc: WorkerDocument }) {
  if (!doc.expiresOn) return <span>No expiry date</span>;
  const date = formatDate(doc.expiresOn);
  switch (doc.status) {
    case 'expired':
      return (
        <>
          <Badge className="bg-destructive/10 text-destructive">Expired</Badge>
          <span>on {date}</span>
        </>
      );
    case 'expiring_soon':
      return (
        <>
          <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-400">
            Expiring soon
          </Badge>
          <span>{date}</span>
        </>
      );
    default:
      return <span>Valid until {date}</span>;
  }
}

/** KYC and other documents on the worker page. Admins add and remove; managers view. */
export function WorkerDocumentsPanel({
  workerId,
  companyId,
  canEdit,
  initialDocuments,
}: {
  workerId: string;
  companyId: string;
  canEdit: boolean;
  initialDocuments: WorkerDocument[];
}) {
  const [docs, setDocs] = useState(initialDocuments);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const header = { 'x-company-id': companyId };

  async function view(doc: WorkerDocument) {
    setError(null);
    // Open the tab now, while the click still counts as a user gesture; fill it in after.
    const tab = window.open('', '_blank');
    try {
      const { data, error } = await api.GET('/api/v1/workers/{id}/documents/{documentId}/url', {
        params: { header, path: { id: workerId, documentId: doc.id } },
      });
      if (!data) throw new Error(error?.message ?? 'Could not open the document');
      if (tab) {
        tab.opener = null;
        tab.location.href = data.url;
      } else {
        window.location.href = data.url;
      }
    } catch (err) {
      tab?.close();
      setError(err instanceof Error ? err.message : 'Could not open the document');
    }
  }

  async function remove(doc: WorkerDocument) {
    if (!confirm(`Remove "${documentTitle(doc)}"?`)) return;
    setError(null);
    const { response, error } = await api.DELETE('/api/v1/workers/{id}/documents/{documentId}', {
      params: { header, path: { id: workerId, documentId: doc.id } },
    });
    if (response.status === 204) setDocs((all) => all.filter((d) => d.id !== doc.id));
    else setError(error?.message ?? 'Could not remove the document');
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <CardTitle>Documents</CardTitle>
          <CardDescription>
            KYC and other papers. Photos or PDFs up to {UPLOAD_MAX_BYTES / (1024 * 1024)} MB.
          </CardDescription>
        </div>
        {canEdit && docs.length > 0 && (
          <Button onClick={() => setOpen(true)}>
            <Upload /> Upload
          </Button>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <FormError message={error} />
        {docs.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center">
            <div className="flex size-10 items-center justify-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400">
              <FileText className="size-5" />
            </div>
            <p className="text-sm text-muted-foreground">No documents yet.</p>
            {canEdit && (
              <Button variant="outline" onClick={() => setOpen(true)}>
                <Plus /> Upload the first document
              </Button>
            )}
          </div>
        ) : (
          <ul className="divide-y rounded-xl border">
            {docs.map((doc) => (
              <li key={doc.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <FileText className="size-4" />
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="font-medium">{documentTitle(doc)}</span>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                    <span className="max-w-56 truncate" title={doc.fileName}>
                      {doc.fileName}
                    </span>
                    <span>· {formatSize(doc.sizeBytes)}</span>
                    <span>·</span>
                    <ExpiryLine doc={doc} />
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" onClick={() => view(doc)}>
                    <ExternalLink /> View
                  </Button>
                  {canEdit && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${documentTitle(doc)}`}
                      onClick={() => remove(doc)}
                    >
                      <Trash2 />
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          {open && (
            <UploadForm
              workerId={workerId}
              companyId={companyId}
              onClose={() => setOpen(false)}
              onUploaded={(doc) => {
                setDocs((all) => [doc, ...all]);
                setOpen(false);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}

const selectClass =
  'h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30';

function UploadForm({
  workerId,
  companyId,
  onClose,
  onUploaded,
}: {
  workerId: string;
  companyId: string;
  onClose: () => void;
  onUploaded: (doc: WorkerDocument) => void;
}) {
  const [type, setType] = useState<WorkerDocumentType>('aadhaar');
  const [label, setLabel] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [step, setStep] = useState<'idle' | 'uploading' | 'saving'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!file) return setError('Choose a file');
    const contentType = documentContentTypeSchema.safeParse(file.type);
    if (!contentType.success) return setError('Upload a JPEG, PNG, WebP or PDF file');
    if (file.size > UPLOAD_MAX_BYTES) return setError('Files can be at most 10 MB');
    if (type === 'other' && !label.trim()) return setError('Give the document a name');

    const header = { 'x-company-id': companyId };
    try {
      setStep('uploading');
      const { data: target, error: uploadError } = await api.POST('/api/v1/uploads', {
        params: { header },
        body: { purpose: 'worker_document', contentType: contentType.data, size: file.size },
      });
      if (!target) throw new Error(uploadError?.message ?? 'Could not start the upload');
      const put = await fetch(target.uploadUrl, {
        method: target.method,
        headers: target.headers,
        body: file,
      });
      if (!put.ok) throw new Error('The upload failed. Please try again.');

      setStep('saving');
      const { data: doc, error: saveError } = await api.POST('/api/v1/workers/{id}/documents', {
        params: { header, path: { id: workerId } },
        body: {
          type,
          label: label.trim() || null,
          fileKey: target.key,
          fileName: file.name,
          expiresOn: expiresOn || null,
        },
      });
      if (!doc) throw new Error(saveError?.message ?? 'Could not save the document');
      onUploaded(doc);
    } catch (err) {
      setError(
        err instanceof TypeError
          ? 'Could not reach the server. Please try again.'
          : err instanceof Error
            ? err.message
            : 'Something went wrong',
      );
      setStep('idle');
    }
  }

  const busy = step !== 'idle';

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Upload a document</DialogTitle>
        <DialogDescription>A clear photo or a scanned PDF, up to 10 MB.</DialogDescription>
      </DialogHeader>
      <FormError message={error} />
      <div className="flex flex-col gap-2">
        <Label htmlFor="doc-type">Document</Label>
        <select
          id="doc-type"
          value={type}
          onChange={(e) => setType(e.target.value as WorkerDocumentType)}
          className={selectClass}
        >
          {Object.entries(TYPE_LABELS).map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      </div>
      {type === 'other' && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="doc-label">Name</Label>
          <Input
            id="doc-label"
            value={label}
            maxLength={80}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. Safety training certificate"
          />
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor="doc-file">File</Label>
        <Input
          id="doc-file"
          type="file"
          accept={ACCEPT}
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="doc-expiry">Expiry date (optional)</Label>
        <Input
          id="doc-expiry"
          type="date"
          value={expiresOn}
          onChange={(e) => setExpiresOn(e.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          Leave empty for documents that don&apos;t expire, like Aadhaar or PAN.
        </p>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {step === 'uploading' ? 'Uploading…' : step === 'saving' ? 'Saving…' : 'Upload'}
        </Button>
      </DialogFooter>
    </form>
  );
}

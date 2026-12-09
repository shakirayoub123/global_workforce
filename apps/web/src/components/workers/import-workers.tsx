'use client';

import {
  importWorkerRowSchema,
  type ImportWorkerRow,
  type ImportWorkersResponse,
} from '@workforce/validators';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  Loader2,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import * as XLSX from 'xlsx';
import { FormError } from '@/components/auth/form-error';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { api } from '@/lib/api';
import { rupeesToPaise } from '@/lib/money';
import { cn } from '@/lib/utils';

/** Column headers we accept (case-insensitive, whitespace-trimmed). */
const COLUMN_SYNONYMS: Record<string, string[]> = {
  name: ['name', 'fullname', 'full name', 'worker name'],
  employeeCode: ['employeecode', 'employee code', 'code', 'empcode', 'empid', 'employee id'],
  pin: ['pin'],
  phone: ['phone', 'mobile', 'phone number', 'mobile number'],
  payType: ['paytype', 'pay type', 'type'],
  rateRupees: ['rate', 'raterupees', 'rate rupees', 'salary', 'wage', 'wage inr', 'salary inr'],
};

const TEMPLATE_HEADERS = ['name', 'employeeCode', 'pin', 'phone', 'payType', 'rateRupees'];

type PreviewRow = {
  index: number;
  raw: Record<string, unknown>;
  parsed?: ImportWorkerRow;
  error?: string;
};

type Stage =
  | { kind: 'idle' }
  | { kind: 'preview'; rows: PreviewRow[]; fileName: string }
  | { kind: 'submitting' }
  | { kind: 'done'; result: ImportWorkersResponse; submittedRows: ImportWorkerRow[] };

export function ImportWorkers({
  companyId,
  companyName,
  companyCode,
}: {
  companyId: string;
  companyName: string;
  companyCode: string;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [stage, setStage] = useState<Stage>({ kind: 'idle' });
  const [error, setError] = useState<string | null>(null);

  function openPicker() {
    inputRef.current?.click();
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ''; // let the admin re-upload the same file name
    if (!file) return;
    setError(null);
    try {
      const rows = await parseFile(file);
      setStage({ kind: 'preview', rows, fileName: file.name });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read that file.');
    }
  }

  async function submit(rows: PreviewRow[]) {
    const valid = rows.filter((r) => r.parsed).map((r) => r.parsed!);
    if (valid.length === 0) {
      setError('No rows pass validation. Fix the file and re-upload.');
      return;
    }
    setStage({ kind: 'submitting' });
    setError(null);
    try {
      const { data, error } = await api.POST('/api/v1/workers/import', {
        params: { header: { 'x-company-id': companyId } },
        body: { workers: valid },
      });
      if (!data) {
        setStage({
          kind: 'preview',
          rows,
          fileName: stage.kind === 'preview' ? stage.fileName : '',
        });
        setError(error?.message ?? 'Import failed. Please try again.');
        return;
      }
      setStage({ kind: 'done', result: data, submittedRows: valid });
    } catch {
      setStage({
        kind: 'preview',
        rows,
        fileName: stage.kind === 'preview' ? stage.fileName : '',
      });
      setError('Could not reach the server. Please try again.');
    }
  }

  function reset() {
    setStage({ kind: 'idle' });
    setError(null);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/workers"
          className="-ml-2 inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> Back to workers
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Import workers</h1>
        <p className="text-sm text-muted-foreground">
          Upload an Excel (.xlsx / .xls) or CSV file. We&apos;ll preview the rows and show any
          problems before anything is saved.
        </p>
      </div>

      {error && <FormError message={error} />}

      {stage.kind === 'idle' && <IdleStage onPick={openPicker} />}

      {stage.kind === 'preview' && (
        <PreviewStage
          fileName={stage.fileName}
          rows={stage.rows}
          onPick={openPicker}
          onSubmit={() => submit(stage.rows)}
          onCancel={reset}
        />
      )}

      {stage.kind === 'submitting' && (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
            <p className="text-sm text-muted-foreground">Creating workers…</p>
          </CardContent>
        </Card>
      )}

      {stage.kind === 'done' && (
        <DoneStage
          result={stage.result}
          companyName={companyName}
          companyCode={companyCode}
          onImportMore={reset}
        />
      )}

      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls,.csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
        onChange={onFile}
        className="hidden"
      />
    </div>
  );
}

/* ---------- Stages ---------- */

function IdleStage({ onPick }: { onPick: () => void }) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-5 py-14 text-center">
        <div className="grid size-16 place-items-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
          <UploadCloud className="size-7" />
        </div>
        <div className="flex max-w-md flex-col gap-1">
          <p className="text-base font-semibold">Drop an Excel or CSV file</p>
          <p className="text-sm text-muted-foreground">
            Up to 500 rows per upload. Columns we read:{' '}
            <span className="font-mono text-xs">{TEMPLATE_HEADERS.join(', ')}</span>.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Button onClick={onPick}>
            <UploadCloud /> Choose file
          </Button>
          <Button variant="outline" onClick={downloadTemplate}>
            <Download /> Download template
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function PreviewStage({
  fileName,
  rows,
  onPick,
  onSubmit,
  onCancel,
}: {
  fileName: string;
  rows: PreviewRow[];
  onPick: () => void;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  const valid = useMemo(() => rows.filter((r) => r.parsed), [rows]);
  const invalid = useMemo(() => rows.filter((r) => r.error), [rows]);
  const showRows = rows.slice(0, 50);

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1">
          <CardTitle className="flex items-center gap-2">
            <FileSpreadsheet className="size-5 text-muted-foreground" /> {fileName}
          </CardTitle>
          <CardDescription>
            {valid.length} ready to import, {invalid.length} with errors
            {rows.length > showRows.length && ` · showing the first ${showRows.length}`}
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={onPick}>
            Change file
          </Button>
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {invalid.length > 0 && (
          <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <div className="flex flex-col gap-0.5">
              <p className="font-medium">{invalid.length} rows will be skipped</p>
              <p className="text-xs">
                Fix the file and re-upload if any of these matter — or import the valid rows now and
                add the rest later.
              </p>
            </div>
          </div>
        )}
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="w-10 pl-4">#</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Employee code</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Pay</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {showRows.map((r) => (
                <TableRow key={r.index} className={cn(r.error && 'bg-destructive/5')}>
                  <TableCell className="pl-4 font-mono text-xs text-muted-foreground">
                    {r.index + 2}
                  </TableCell>
                  <TableCell>{String(r.raw.name ?? '—')}</TableCell>
                  <TableCell className="font-mono text-xs">
                    {String(r.raw.employeeCode ?? '—')}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {String(r.raw.phone ?? '—')}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {r.parsed
                      ? `${r.parsed.payType ?? 'daily'}${r.parsed.rateMinor ? ` · ${(Number(r.parsed.rateMinor) / 100).toLocaleString('en-IN')} ₹` : ''}`
                      : '—'}
                  </TableCell>
                  <TableCell>
                    {r.error ? (
                      <Badge className="bg-destructive/10 text-destructive">{r.error}</Badge>
                    ) : (
                      <Badge className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                        Ready
                      </Badge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button disabled={valid.length === 0} onClick={onSubmit}>
            Import {valid.length} {valid.length === 1 ? 'worker' : 'workers'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function DoneStage({
  result,
  companyName,
  companyCode,
  onImportMore,
}: {
  result: ImportWorkersResponse;
  companyName: string;
  companyCode: string;
  onImportMore: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const loginUrl =
    typeof window === 'undefined' ? '' : `${window.location.origin}/w/login?company=${companyCode}`;

  const slip = result.created
    .map(
      (w) =>
        `${w.name} — company ${companyCode}, code ${w.employeeCode}, PIN ${w.pin}, ${loginUrl}`,
    )
    .join('\n');

  async function copyAll() {
    try {
      await navigator.clipboard.writeText(slip);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-3 sm:grid-cols-2">
        <Card className="border-emerald-200 bg-emerald-50/40 dark:border-emerald-500/30 dark:bg-emerald-500/10">
          <CardContent className="flex items-center gap-3 py-5">
            <CheckCircle2 className="size-8 text-emerald-600 dark:text-emerald-400" />
            <div>
              <p className="text-2xl font-semibold tabular-nums">{result.created.length}</p>
              <p className="text-xs text-muted-foreground">Added to {companyName}</p>
            </div>
          </CardContent>
        </Card>
        <Card className="border-rose-200 bg-rose-50/40 dark:border-rose-500/30 dark:bg-rose-500/10">
          <CardContent className="flex items-center gap-3 py-5">
            <XCircle className="size-8 text-rose-600 dark:text-rose-400" />
            <div>
              <p className="text-2xl font-semibold tabular-nums">{result.failed.length}</p>
              <p className="text-xs text-muted-foreground">Skipped — fix and re-upload</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {result.created.length > 0 && (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle>Sign-in details</CardTitle>
              <CardDescription>
                Workers sign in with the company code, their employee code and PIN. Copy the whole
                list — PINs are only shown once.
              </CardDescription>
            </div>
            <Button variant="outline" onClick={copyAll}>
              <Copy /> {copied ? 'Copied' : 'Copy all'}
            </Button>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="pl-4">Name</TableHead>
                    <TableHead>Employee code</TableHead>
                    <TableHead>PIN</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.created.map((w) => (
                    <TableRow key={w.membershipId}>
                      <TableCell className="pl-4">{w.name}</TableCell>
                      <TableCell className="font-mono text-xs">{w.employeeCode}</TableCell>
                      <TableCell className="font-mono tracking-[0.3em]">{w.pin}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {result.failed.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Skipped rows</CardTitle>
            <CardDescription>
              These rows weren&apos;t created. Fix them in the file and upload again.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40 hover:bg-muted/40">
                    <TableHead className="w-10 pl-4">#</TableHead>
                    <TableHead>Employee code</TableHead>
                    <TableHead>Reason</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.failed.map((f) => (
                    <TableRow key={`${f.row}-${f.employeeCode}`}>
                      <TableCell className="pl-4 font-mono text-xs text-muted-foreground">
                        {f.row + 2}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{f.employeeCode}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{f.message}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-3">
        <Button variant="outline" onClick={onImportMore}>
          Import another file
        </Button>
        <Link
          href="/workers"
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-xs transition hover:bg-primary/90"
        >
          Go to workers
        </Link>
      </div>
    </div>
  );
}

/* ---------- Parsing helpers ---------- */

async function parseFile(file: File): Promise<PreviewRow[]> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error('The file is empty.');
  const sheet = workbook.Sheets[sheetName]!;
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
  });

  if (raw.length === 0) throw new Error('No rows found in the first sheet.');
  if (raw.length > 500) {
    throw new Error(`Too many rows (${raw.length}). The limit is 500 per upload.`);
  }

  const headerMap = buildHeaderMap(Object.keys(raw[0] ?? {}));
  if (!headerMap.name || !headerMap.employeeCode) {
    throw new Error('The file needs at least "name" and "employeeCode" columns.');
  }

  return raw.map((row, index) => {
    const obj: Record<string, unknown> = {};
    for (const key of Object.keys(COLUMN_SYNONYMS)) {
      const source = headerMap[key];
      if (!source) continue;
      const value = row[source];
      if (value === '' || value == null) continue;
      obj[key] = value;
    }
    return parseRow(index, obj);
  });
}

function buildHeaderMap(headers: string[]): Record<string, string | undefined> {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  const map: Record<string, string | undefined> = {};
  for (const [field, aliases] of Object.entries(COLUMN_SYNONYMS)) {
    const found = headers.find((h) => aliases.includes(norm(h)));
    if (found) map[field] = found;
  }
  return map;
}

function parseRow(index: number, raw: Record<string, unknown>): PreviewRow {
  const row = { index, raw };
  // Normalise optional fields before Zod — Excel often gives numbers / booleans.
  const prepared: Record<string, unknown> = { ...raw };
  if (prepared.rateRupees !== undefined) {
    try {
      prepared.rateMinor = rupeesToPaise(String(prepared.rateRupees).trim());
    } catch (err) {
      return { ...row, error: err instanceof Error ? err.message : 'Invalid rate' };
    }
    delete prepared.rateRupees;
  }
  if (prepared.pin !== undefined) prepared.pin = String(prepared.pin).trim();
  if (prepared.phone !== undefined) prepared.phone = String(prepared.phone).trim();
  if (prepared.payType !== undefined) {
    prepared.payType = String(prepared.payType).trim().toLowerCase();
  }

  const result = importWorkerRowSchema.safeParse(prepared);
  if (!result.success) {
    return { ...row, error: result.error.issues[0]?.message ?? 'Invalid row' };
  }
  return { ...row, parsed: result.data };
}

function downloadTemplate() {
  const data = [
    [...TEMPLATE_HEADERS],
    ['Ravi Kumar', 'W-001', '', '98765 43210', 'daily', '750'],
    ['Priya Shah', 'W-002', '', '98765 43211', 'monthly', '25000'],
  ];
  const sheet = XLSX.utils.aoa_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Workers');
  XLSX.writeFile(workbook, 'workers-template.xlsx');
}

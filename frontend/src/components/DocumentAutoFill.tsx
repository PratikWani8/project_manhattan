import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileImage,
  FileText,
  Loader2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { ApiError, apiUploadFormData } from '../services/api';

export interface FieldDescriptor {
  key: string;
  label: string;
  description: string;
  type:
    | 'string'
    | 'text'
    | 'date'
    | 'time'
    | 'number'
    | 'integer'
    | 'boolean'
    | 'enum'
    | 'list'
    | 'email'
    | 'phone';
  options?: readonly string[];
  min?: number;
  max?: number;
  rules?: string;
}

export interface ConflictOption {
  value: unknown;
  sourceDocument: string;
  confidence: number;
}

export interface ExtractedFieldResult {
  value: unknown;
  confidence: number;
  sourceDocument?: string | null;
  source?: { document: string; page?: number | null } | null;
  reason?: string | null;
  needsReview: boolean;
  conflicts: ConflictOption[];
}

export interface DocumentMeta {
  filename: string;
  mimeType?: string;
  sizeBytes: number;
  status: 'extracted' | 'ocr_pending' | 'ocr_completed' | 'empty' | 'error';
  textLength?: number;
  extractionMode?: string;
  error?: string;
}

export interface ExtractionSummary {
  totalFields: number;
  mappedFields: number;
  needsReview: number;
  missingFields: number;
}

export interface ProviderMetadata {
  visionProvider?: string;
  visionModel?: string;
  visionConfigured?: boolean;
  visionUsed?: boolean;
  textProvider?: string;
  textModel?: string;
}

export interface ExtractDocumentResponse {
  success: boolean;
  documents: DocumentMeta[];
  documentSources?: DocumentMeta[];
  extractedData: Record<string, ExtractedFieldResult>;
  summary: ExtractionSummary;
  extractionSummary?: ExtractionSummary;
  providers?: ProviderMetadata;
  warnings?: string[];
  error?: string;
}

const MAX_FILES = 5;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED_EXTS = ['.pdf', '.docx', '.jpg', '.jpeg', '.png'];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fileTypeLabel(file: File): string {
  const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
  if (ext === '.pdf') return 'PDF';
  if (ext === '.docx') return 'DOCX';
  if (ext === '.jpg' || ext === '.jpeg') return 'JPG';
  if (ext === '.png') return 'PNG';
  return file.type || 'FILE';
}

function isAllowedFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return ALLOWED_EXTS.some((ext) => lower.endsWith(ext));
}

interface DocumentAutoFillProps {
  fieldSchema: FieldDescriptor[];
  overwriteManual: boolean;
  onOverwriteManualChange: (value: boolean) => void;
  onExtracted: (result: ExtractDocumentResponse, overwriteManual: boolean) => void;
}

export function DocumentAutoFill({
  fieldSchema,
  overwriteManual,
  onOverwriteManualChange,
  onExtracted,
}: DocumentAutoFillProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ExtractDocumentResponse | null>(null);

  const addFiles = (incoming: FileList | File[]) => {
    setError(null);
    const list = Array.from(incoming);
    if (list.length === 0) return;

    const errors: string[] = [];
    const accepted: File[] = [];

    for (const file of list) {
      if (!isAllowedFile(file)) {
        errors.push(`"${file.name}" is not a supported format (PDF, DOCX, JPG, PNG only).`);
        continue;
      }
      if (file.size === 0) {
        errors.push(`"${file.name}" is empty.`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        errors.push(`"${file.name}" exceeds the 10 MB per-file limit.`);
        continue;
      }
      const duplicate = files.some((f) => f.name === file.name && f.size === file.size);
      if (!duplicate) {
        accepted.push(file);
      }
    }

    const next = [...files, ...accepted];
    if (next.length > MAX_FILES) {
      errors.push(`You can upload up to ${MAX_FILES} documents at a time.`);
      setFiles(next.slice(0, MAX_FILES));
    } else {
      setFiles(next);
    }

    if (errors.length > 0) {
      setError(errors.join(' '));
    }
  };

  const removeFile = (index: number) => {
    setFiles((prev) => prev.filter((_, idx) => idx !== index));
    setError(null);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files?.length) {
      addFiles(e.dataTransfer.files);
    }
  };

  const handleExtract = async () => {
    if (files.length === 0) {
      setError('Please add at least one PDF, DOCX, JPG, or PNG document first.');
      return;
    }

    setError(null);
    setExtracting(true);
    setUploadProgress(0);

    try {
      const formData = new FormData();
      for (const file of files) {
        formData.append('files', file);
      }
      formData.append('fieldSchema', JSON.stringify(fieldSchema));

      const response = await apiUploadFormData<ExtractDocumentResponse>(
        '/api/events/extract-document-data',
        formData,
        (pct) => setUploadProgress(pct)
      );

      setResult(response);
      onExtracted(response, overwriteManual);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Failed to extract information from the uploaded documents. Please retry.'
      );
    } finally {
      setExtracting(false);
    }
  };

  const docMetaByName = new Map<string, DocumentMeta>();
  result?.documents?.forEach((d) => docMetaByName.set(d.filename, d));

  return (
    <div className="mb-6 rounded-md border border-border bg-card p-5 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-primaryText">
            <Sparkles className="h-4 w-4 text-accent" aria-hidden="true" />
            <span>AI Document Auto-Fill</span>
            <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-mutedText">
              Optional
            </span>
          </div>
          <p className="mt-1 text-xs text-secondaryText">
            Upload proposals, brochures, schedules, or flyers (PDF, DOCX, JPG, PNG) to extract and
            map fields automatically. Nothing is submitted until you review and confirm.
          </p>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-[11px] text-secondaryText">
          <input
            type="checkbox"
            checked={overwriteManual}
            onChange={(e) => onOverwriteManualChange(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-border"
          />
          Overwrite manually edited fields
        </label>
      </div>

      {/* Drop zone */}
      <div
        role="button"
        tabIndex={0}
        aria-label="Upload supporting event documents"
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        className={`mt-4 flex cursor-pointer flex-col items-center justify-center rounded-md border border-dashed px-4 py-6 text-center transition-colors ${
          dragActive
            ? 'border-accent bg-accent/10'
            : 'border-border bg-surface/60 hover:border-accent/60'
        }`}
      >
        <Upload className="h-5 w-5 text-accent" aria-hidden="true" />
        <p className="mt-2 text-xs font-medium text-primaryText">
          Drag &amp; drop documents here, or <span className="text-accentText underline">browse</span>
        </p>
        <p className="mt-1 text-[11px] text-mutedText">
          PDF, DOCX, JPG, PNG · Up to {MAX_FILES} files · Max 10 MB each
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.docx,.jpg,.jpeg,.png"
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
      </div>

      {/* Selected file list */}
      {files.length > 0 && (
        <ul className="mt-3 space-y-2" aria-label="Uploaded documents">
          {files.map((file, idx) => {
            const label = fileTypeLabel(file);
            const meta = docMetaByName.get(file.name);
            const isImage = label === 'JPG' || label === 'PNG';
            return (
              <li
                key={`${file.name}-${file.size}`}
                className="flex items-center justify-between gap-3 rounded border border-border bg-surface px-3 py-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {isImage ? (
                    <FileImage className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                  ) : (
                    <FileText className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                  )}
                  <div className="min-w-0">
                    <div className="truncate font-medium text-primaryText">{file.name}</div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-mutedText">
                      <span>{label}</span>
                      <span>·</span>
                      <span>{formatFileSize(file.size)}</span>
                      {meta?.status === 'extracted' && (
                        <span className="text-success">Extracted</span>
                      )}
                      {meta?.status === 'ocr_completed' && (
                        <span className="text-success">OCR complete</span>
                      )}
                      {meta?.status === 'empty' && (
                        <span className="text-warning">No text found</span>
                      )}
                      {meta?.status === 'error' && (
                        <span className="text-danger">{meta.error || 'Error'}</span>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={extracting}
                  aria-label={`Remove ${file.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    removeFile(idx);
                  }}
                  className="rounded p-1 text-mutedText hover:bg-card hover:text-danger disabled:opacity-40"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {/* Upload / processing progress */}
      {extracting && (
        <div className="mt-3 space-y-1.5" role="status" aria-live="polite">
          <div className="flex items-center justify-between text-[11px] text-secondaryText">
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" aria-hidden="true" />
              {uploadProgress < 100
                ? `Uploading documents (${uploadProgress}%)...`
                : 'Extracting text & mapping event fields with AI...'}
            </span>
            <span className="font-mono">{uploadProgress}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded bg-border/60">
            <div
              className="h-full bg-accent transition-[width] duration-150"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        </div>
      )}

      {/* Error banner */}
      {error && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 rounded border border-danger/30 bg-danger/10 p-3 text-xs text-danger"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* Action button */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <span className="text-[11px] text-mutedText">
          {files.length === 0
            ? 'No documents added yet.'
            : `${files.length} document${files.length === 1 ? '' : 's'} ready for extraction.`}
        </span>
        <button
          type="button"
          disabled={files.length === 0 || extracting}
          onClick={handleExtract}
          className="inline-flex items-center gap-1.5 rounded bg-accent px-4 py-2 text-xs font-semibold text-accentFg transition-colors hover:bg-accentHover disabled:opacity-50"
        >
          {extracting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {extracting ? 'Extracting...' : 'Extract Information with AI'}
        </button>
      </div>

      {/* Extraction summary */}
      {result && result.summary && (
        <div className="mt-4 space-y-3 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-success">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Extraction complete — review highlighted fields below before creating the event.</span>
            </div>
            {result.providers && (
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-mutedText">
                {result.providers.visionUsed && result.providers.visionModel && (
                  <span className="rounded border border-border bg-surface px-1.5 py-0.5">
                    Vision: Cloudflare ({result.providers.visionModel.replace('@cf/meta/', '')})
                  </span>
                )}
                {result.providers.textModel && (
                  <span className="rounded border border-border bg-surface px-1.5 py-0.5">
                    Mapping: Groq ({result.providers.textModel})
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded border border-border bg-surface p-2.5 text-center">
              <div className="font-mono text-sm font-semibold text-primaryText">
                {result.summary.totalFields}
              </div>
              <div className="text-[10px] text-mutedText">Total Fields</div>
            </div>
            <div className="rounded border border-success/30 bg-success/5 p-2.5 text-center">
              <div className="font-mono text-sm font-semibold text-success">
                {result.summary.mappedFields}
              </div>
              <div className="text-[10px] text-mutedText">Mapped</div>
            </div>
            <div className="rounded border border-warning/30 bg-warning/5 p-2.5 text-center">
              <div className="font-mono text-sm font-semibold text-warning">
                {result.summary.needsReview}
              </div>
              <div className="text-[10px] text-mutedText">Needs Review</div>
            </div>
            <div className="rounded border border-border bg-surface p-2.5 text-center">
              <div className="font-mono text-sm font-semibold text-secondaryText">
                {result.summary.missingFields}
              </div>
              <div className="text-[10px] text-mutedText">Not Found</div>
            </div>
          </div>

          {result.warnings && result.warnings.length > 0 && (
            <div className="rounded border border-warning/30 bg-warning/10 p-3 text-[11px] text-warning">
              <div className="flex items-center gap-1.5 font-medium">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Extraction Notices</span>
              </div>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {result.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

interface FieldExtractionBadgeProps {
  field?: ExtractedFieldResult;
  preservedManual?: boolean;
  onApplyValue?: (val: unknown) => void;
}

export function FieldExtractionBadge({
  field,
  preservedManual,
  onApplyValue,
}: FieldExtractionBadgeProps) {
  if (!field) return null;

  if (field.value === null || field.value === undefined) {
    if (field.needsReview && field.reason) {
      return (
        <p className="mt-1 flex items-center gap-1 text-[10px] text-warning">
          <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{field.reason}</span>
        </p>
      );
    }
    return <p className="mt-1 text-[10px] text-mutedText">Not found in documents</p>;
  }

  const pct = Math.round((field.confidence || 0) * 100);
  const badgeClass = field.needsReview
    ? 'text-warning'
    : 'text-success';

  return (
    <div className="mt-1 space-y-1 text-[10px]">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <span className={`inline-flex items-center gap-1 font-medium ${badgeClass}`}>
          {field.needsReview ? (
            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
          )}
          {field.needsReview ? `Review (${pct}%)` : `Extracted (${pct}%)`}
        </span>
        {(field.source?.document || field.sourceDocument) && (
          <span className="truncate text-mutedText">
            from {field.source?.document || field.sourceDocument}
            {field.source?.page ? ` · p.${field.source.page}` : ''}
          </span>
        )}
        {preservedManual && (
          <span className="rounded bg-surface px-1 text-secondaryText">
            Kept manual value
          </span>
        )}
      </div>
      {field.reason && <p className="text-mutedText">{field.reason}</p>}
      {field.conflicts && field.conflicts.length > 0 && onApplyValue && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-warning">Conflicts:</span>
          {field.conflicts.map((c, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => onApplyValue(c.value)}
              className="rounded border border-warning/40 bg-warning/10 px-1.5 py-0.5 text-[10px] text-warning hover:bg-warning/20"
            >
              Use &ldquo;{String(c.value)}&rdquo; ({c.sourceDocument})
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

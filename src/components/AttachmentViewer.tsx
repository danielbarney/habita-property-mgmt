import React, { useEffect, useState } from 'react';
import {
  Download,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  Paperclip,
  X,
} from 'lucide-react';
import { AttachmentMeta, PendingAttachment } from '../types/models';
import {
  ACCEPTED_ATTACHMENT_TYPES,
  ACCEPTED_PHOTO_TYPES,
  formatFileSize,
  getAttachmentUrl,
  isImageAttachment,
  triggerAttachmentDownload,
  validateAttachmentFile,
} from '../lib/attachments';
import {
  classifyAttachmentMime,
  inferAttachmentSection,
  trackEvent,
} from '../lib/analytics';

interface AttachmentInputProps {
  value: PendingAttachment | null;
  onChange: (next: PendingAttachment | null) => void;
  onError?: (message: string) => void;
  id: string;
  label?: string;
  imagesOnly?: boolean;
  placeholderText?: string;
}

export const AttachmentInput: React.FC<AttachmentInputProps> = ({
  value,
  onChange,
  onError,
  id,
  label = 'Adjuntar foto o documento (opcional)',
  imagesOnly = false,
  placeholderText,
}) => {
  useEffect(() => {
    const preview = value?.previewUrl;
    return () => {
      if (preview) {
        URL.revokeObjectURL(preview);
      }
    };
  }, [value?.previewUrl]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const validated = validateAttachmentFile(file, { imagesOnly });
      onChange(validated);
    } catch (err: unknown) {
      if (onError) {
        onError(err instanceof Error ? err.message : 'No se pudo adjuntar el archivo.');
      }
    }
  };

  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-slate-700 mb-1.5">
        {label}
      </label>

      {value ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2">
          <div className="flex items-center gap-3 min-w-0">
            {isImageAttachment(value) && value.previewUrl ? (
              <img
                src={value.previewUrl}
                alt={value.name}
                className="h-10 w-10 rounded object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="h-10 w-10 rounded bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0">
                <FileText className="h-4 w-4 text-slate-600" />
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xs font-medium text-slate-900 truncate">{value.name}</div>
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                {formatFileSize(value.size)} · Listo para subir
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label="Quitar archivo adjunto"
            className="p-1.5 text-slate-400 hover:text-red-600 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <label
          htmlFor={id}
          className="flex items-center justify-between gap-3 rounded-lg border border-dashed border-slate-300 bg-white hover:bg-slate-50 px-3 py-2.5 text-xs text-slate-600 transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            {imagesOnly ? (
              <ImageIcon className="h-4 w-4 text-slate-400 shrink-0" />
            ) : (
              <Paperclip className="h-4 w-4 text-slate-400 shrink-0" />
            )}
            <span className="truncate">
              {placeholderText ||
                (imagesOnly
                  ? 'Subir foto (JPG, PNG, WebP · hasta 10 MB)'
                  : 'Elegir foto (JPG, PNG, WebP) o documento (PDF, Word, Excel, CSV · hasta 10 MB)')}
            </span>
          </span>
          <span className="font-medium text-slate-900 shrink-0">Explorar</span>
          <input
            id={id}
            type="file"
            accept={imagesOnly ? ACCEPTED_PHOTO_TYPES : ACCEPTED_ATTACHMENT_TYPES}
            onChange={handleFileChange}
            className="sr-only"
          />
        </label>
      )}
    </div>
  );
};

interface AttachmentDisplayProps {
  attachment: AttachmentMeta | null | undefined;
  buttonLabel?: string;
}

function isPdfAttachment(attachment: AttachmentMeta): boolean {
  return (
    attachment.mimeType === 'application/pdf' ||
    attachment.name.toLowerCase().endsWith('.pdf')
  );
}

export const AttachmentDisplay: React.FC<AttachmentDisplayProps> = ({
  attachment,
  buttonLabel,
}) => {
  const [viewerOpen, setViewerOpen] = useState(false);

  useEffect(() => {
    if (!viewerOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setViewerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewerOpen]);

  const src = getAttachmentUrl(attachment);
  if (!attachment || !src) return null;

  const isImg = isImageAttachment(attachment);
  const isPdf = isPdfAttachment(attachment);
  const actionLabel = buttonLabel || (isImg ? 'Ver imagen' : 'Ver archivo');

  const logAttachmentAction = (action: 'preview' | 'download') => {
    trackEvent('attachment_opened', {
      section: inferAttachmentSection(attachment.storagePath),
      file_type: classifyAttachmentMime(attachment.mimeType),
      action,
    });
  };

  const handleOpenPreview = () => {
    logAttachmentAction('preview');
    setViewerOpen(true);
  };

  const handleDownload = () => {
    logAttachmentAction('download');
    triggerAttachmentDownload(attachment);
  };

  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-2 max-w-full">
      <button
        type="button"
        onClick={handleOpenPreview}
        className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 px-3 py-1.5 text-left text-xs font-medium text-slate-800 transition-colors cursor-pointer max-w-full"
      >
        {isImg ? (
          <ImageIcon className="h-3.5 w-3.5 text-slate-500 shrink-0" />
        ) : (
          <FileText className="h-3.5 w-3.5 text-slate-500 shrink-0" />
        )}
        <span className="shrink-0">{actionLabel}</span>
        <span className="text-slate-300 shrink-0" aria-hidden="true">
          ·
        </span>
        <span className="text-slate-500 font-normal truncate max-w-[180px]">
          {attachment.name}
        </span>
        <Eye className="h-3.5 w-3.5 text-slate-400 shrink-0" />
      </button>

      <button
        type="button"
        onClick={handleDownload}
        title={`Descargar ${attachment.name}`}
        className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
      >
        <Download className="h-3.5 w-3.5" />
        <span>Descargar</span>
      </button>

      {viewerOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={attachment.name}
          onClick={() => setViewerOpen(false)}
        >
          <div
            className="relative max-w-4xl w-full bg-white rounded-xl overflow-hidden shadow-2xl border border-slate-200 flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                {isImg ? (
                  <ImageIcon className="h-4 w-4 text-slate-500 shrink-0" />
                ) : (
                  <FileText className="h-4 w-4 text-slate-500 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 truncate">
                    {attachment.name}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {formatFileSize(attachment.size)}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={src}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Abrir en pestaña</span>
                </a>
                <button
                  type="button"
                  onClick={() => triggerAttachmentDownload(attachment)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-medium text-white cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Descargar</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewerOpen(false)}
                  aria-label="Cerrar vista previa"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {isImg ? (
              <div className="bg-slate-950 flex items-center justify-center flex-1 overflow-auto p-3">
                <img
                  src={src}
                  alt={attachment.name}
                  className="max-h-[75vh] w-auto object-contain rounded"
                />
              </div>
            ) : isPdf ? (
              <div className="flex flex-col flex-1 bg-slate-100">
                <iframe
                  src={src}
                  title={attachment.name}
                  className="w-full h-[72vh] bg-white border-0"
                />
                <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500 text-center">
                  Si el documento PDF no se muestra en tu navegador, usa «Abrir en pestaña» o
                  «Descargar».
                </div>
              </div>
            ) : (
              <div className="p-10 bg-slate-50 flex flex-col items-center justify-center text-center space-y-4">
                <div className="h-14 w-14 rounded-xl bg-white border border-slate-200 flex items-center justify-center shadow-xs">
                  <FileText className="h-7 w-7 text-slate-600" />
                </div>
                <div className="space-y-1 max-w-md">
                  <div className="text-sm font-semibold text-slate-900 break-all">
                    {attachment.name}
                  </div>
                  <div className="text-xs text-slate-500">
                    {formatFileSize(attachment.size)} · Este tipo de archivo no admite vista previa
                    directa.
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <a
                    href={src}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Abrir archivo</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => triggerAttachmentDownload(attachment)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-xs font-medium text-white cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Descargar archivo</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

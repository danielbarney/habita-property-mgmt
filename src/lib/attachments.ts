import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { storage } from './firebase';
import { AttachmentMeta, FIELD_LIMITS, PendingAttachment } from '../types/models';

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const ALLOWED_DOC_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const FALLBACK_MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  txt: 'text/plain',
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

export const ACCEPTED_ATTACHMENT_TYPES =
  'image/jpeg,image/png,image/webp,image/gif,.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv';

export const ACCEPTED_PHOTO_TYPES = 'image/jpeg,image/png,image/webp,image/gif';

export type AttachmentFolder =
  | 'cover'
  | 'announcements'
  | 'tickets'
  | 'ticketEvidence'
  | 'requests'
  | 'expenses'
  | 'financialReports';

export function isImageAttachment(attachment: { mimeType: string }): boolean {
  return attachment.mimeType.startsWith('image/');
}

const SAFE_LEGACY_DATA_URL_PATTERN =
  /^data:(?:image\/(?:jpeg|png|webp|gif)|application\/pdf);base64,[A-Za-z0-9+/=]+$/i;

export function getAttachmentUrl(attachment: AttachmentMeta | null | undefined): string | null {
  if (!attachment) return null;
  if (typeof attachment.url === 'string' && attachment.url.startsWith('https://')) {
    return attachment.url;
  }
  if (
    typeof attachment.dataUrl === 'string' &&
    SAFE_LEGACY_DATA_URL_PATTERN.test(attachment.dataUrl)
  ) {
    return attachment.dataUrl;
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function validateAttachmentFile(
  file: File,
  options?: { imagesOnly?: boolean }
): PendingAttachment {
  const safeName = file.name.trim().slice(0, FIELD_LIMITS.ATTACHMENT_NAME_MAX) || 'attachment';
  const rawMime = (file.type || '').toLowerCase();
  const ext = safeName.split('.').pop()?.toLowerCase() || '';

  const isImage =
    ALLOWED_IMAGE_MIMES.has(rawMime) ||
    ['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext);

  if (options?.imagesOnly && !isImage) {
    throw new Error('Por favor, sube una foto (JPG, PNG, WebP o GIF).');
  }

  const isKnownMime = ALLOWED_IMAGE_MIMES.has(rawMime) || ALLOWED_DOC_MIMES.has(rawMime);
  const resolvedMime = isKnownMime ? rawMime : FALLBACK_MIME_BY_EXT[ext] || '';

  if (!resolvedMime) {
    throw new Error(
      'Por favor, sube una imagen (JPG, PNG, WebP, GIF) o un documento (PDF, Word, Excel, CSV, TXT).'
    );
  }

  if (file.size <= 0) {
    throw new Error('El archivo seleccionado parece estar vacío.');
  }

  if (file.size > FIELD_LIMITS.ATTACHMENT_SIZE_MAX) {
    throw new Error('Los archivos deben pesar 10 MB o menos. Selecciona un archivo más pequeño.');
  }

  const previewUrl = resolvedMime.startsWith('image/') ? URL.createObjectURL(file) : null;

  return {
    file,
    name: safeName,
    mimeType: resolvedMime,
    size: file.size,
    previewUrl,
  };
}

function sanitizeStorageFileName(name: string): string {
  return (
    name
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/_+/g, '_')
      .slice(0, 120) || 'file'
  );
}

export async function uploadAttachmentToStorage(
  propertyId: string,
  folder: AttachmentFolder,
  pending: PendingAttachment
): Promise<AttachmentMeta> {
  const uniquePrefix = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const safeFileName = sanitizeStorageFileName(pending.name);
  const storagePath = `properties/${propertyId}/${folder}/${uniquePrefix}_${safeFileName}`.slice(
    0,
    FIELD_LIMITS.ATTACHMENT_PATH_MAX
  );

  const storageRef = ref(storage, storagePath);
  const snapshot = await uploadBytes(storageRef, pending.file, {
    contentType: pending.mimeType,
    customMetadata: {
      originalName: pending.name,
      propertyId,
      folder,
    },
  });

  const url = await getDownloadURL(snapshot.ref);

  return {
    name: pending.name,
    mimeType: pending.mimeType,
    size: pending.size,
    url: url.slice(0, FIELD_LIMITS.ATTACHMENT_URL_MAX),
    storagePath,
  };
}

export async function uploadPaymentReceiptToStorage(
  propertyId: string,
  residentUid: string,
  pending: PendingAttachment
): Promise<AttachmentMeta> {
  const uniquePrefix = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const safeFileName = sanitizeStorageFileName(pending.name);
  const storagePath = `properties/${propertyId}/paymentReceipts/${residentUid}/${uniquePrefix}_${safeFileName}`.slice(
    0,
    FIELD_LIMITS.ATTACHMENT_PATH_MAX
  );

  const storageRef = ref(storage, storagePath);
  const snapshot = await uploadBytes(storageRef, pending.file, {
    contentType: pending.mimeType,
    customMetadata: {
      originalName: pending.name,
      propertyId,
      residentUid,
      folder: 'paymentReceipts',
    },
  });

  const url = await getDownloadURL(snapshot.ref);

  return {
    name: pending.name,
    mimeType: pending.mimeType,
    size: pending.size,
    url: url.slice(0, FIELD_LIMITS.ATTACHMENT_URL_MAX),
    storagePath,
  };
}

export async function uploadUserAvatarToStorage(
  userId: string,
  pending: PendingAttachment
): Promise<{ url: string; storagePath: string }> {
  const uniquePrefix = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const safeFileName = sanitizeStorageFileName(pending.name);
  const storagePath = `users/${userId}/avatar/${uniquePrefix}_${safeFileName}`.slice(
    0,
    FIELD_LIMITS.ATTACHMENT_PATH_MAX
  );

  const storageRef = ref(storage, storagePath);
  const snapshot = await uploadBytes(storageRef, pending.file, {
    contentType: pending.mimeType,
    customMetadata: {
      originalName: pending.name,
      userId,
      folder: 'avatar',
    },
  });

  const url = await getDownloadURL(snapshot.ref);

  return {
    url: url.slice(0, FIELD_LIMITS.ATTACHMENT_URL_MAX),
    storagePath,
  };
}

export async function deleteStoragePath(storagePath: string | null | undefined): Promise<void> {
  if (!storagePath) return;
  try {
    await deleteObject(ref(storage, storagePath));
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code !== 'storage/object-not-found') {
      console.warn('Unable to delete stored file:', err);
    }
  }
}

export async function deleteAttachmentFromStorage(
  attachment: AttachmentMeta | null | undefined
): Promise<void> {
  await deleteStoragePath(attachment?.storagePath);
}

export function triggerAttachmentDownload(attachment: AttachmentMeta): void {
  const href = getAttachmentUrl(attachment);
  if (!href) return;
  const link = document.createElement('a');
  link.href = href;
  link.download = attachment.name;
  if (href.startsWith('http://') || href.startsWith('https://')) {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

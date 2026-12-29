const MIME_TYPES = Object.freeze({
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/webp': 'image',
  'image/gif': 'image',
  'video/mp4': 'video',
  'video/webm': 'video',
  'audio/webm': 'audio',
  'audio/ogg': 'audio',
  'audio/mpeg': 'audio',
  'audio/mp4': 'audio',
  'audio/wav': 'audio',
  'application/pdf': 'file',
  'text/plain': 'file'
});

const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_AUDIO_BYTES = 12 * 1024 * 1024;
const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024;

export function normalizeChatAttachment(input = {}) {
  const contentType = String(input.contentType || '').split(';')[0].trim().toLowerCase();
  const type = MIME_TYPES[contentType];
  const size = Number(input.size);
  const rawName = String(input.name || '').trim();
  if (!type || !Number.isSafeInteger(size) || size < 1 || size > MAX_ATTACHMENT_BYTES
    || (type === 'audio' && size > MAX_AUDIO_BYTES)
    || (type === 'file' && size > MAX_DOCUMENT_BYTES)
    || !rawName || rawName.length > 200) return null;

  const name = rawName
    .normalize('NFKC')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(-160) || 'attachment';

  return { name, contentType, size, type };
}

export function isChatAttachmentPath(path, targetType, targetId) {
  if (typeof path !== 'string' || !['direct', 'group'].includes(targetType)
    || typeof targetId !== 'string' || !targetId || targetId.includes('/')
    || path.includes('..') || path.includes('\\') || path.length > 700) return false;
  const parts = path.split('/');
  return parts.length === 5
    && parts[0] === 'chat-attachments'
    && parts[1] === targetType
    && parts[2] === targetId
    && /^[A-Za-z0-9_-]{1,128}$/.test(parts[3])
    && /^[0-9a-f-]{36}-[A-Za-z0-9._-]{1,160}$/i.test(parts[4]);
}

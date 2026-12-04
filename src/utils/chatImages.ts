import type { AgentChatAttachment } from '../types/cmms';

export const MAX_CHAT_ATTACHMENTS = 3;
const MAX_IMAGE_DIMENSION = 1280;
const JPEG_QUALITY = 0.84;
const ALLOWED_MIME_TYPES = new Set<AgentChatAttachment['mimeType']>([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

function normalizeMimeType(rawType: string): AgentChatAttachment['mimeType'] {
  const lower = rawType.toLowerCase().trim();
  if (lower === 'image/png') return 'image/png';
  if (lower === 'image/webp') return 'image/webp';
  if (lower === 'image/gif') return 'image/gif';
  return 'image/jpeg';
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Unable to read image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unable to decode image file.'));
    img.src = src;
  });
}

export function canvasToChatAttachment(
  canvas: HTMLCanvasElement,
  fileName = `capture-${Date.now()}.jpg`
): AgentChatAttachment {
  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  const commaIdx = dataUrl.indexOf(',');
  const dataBase64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
  return {
    id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: fileName,
    mimeType: 'image/jpeg',
    dataBase64,
    previewUrl: dataUrl,
    sizeBytes: Math.round((dataBase64.length * 3) / 4),
  };
}

export async function fileToChatAttachment(file: File): Promise<AgentChatAttachment> {
  if (!file.type || !file.type.toLowerCase().startsWith('image/')) {
    throw new Error(`"${file.name || 'File'}" is not a supported image.`);
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const mime = normalizeMimeType(file.type);

  // Preserve small animated GIFs or already-compact valid images without re-encoding
  if (mime === 'image/gif' && file.size <= 1_800_000) {
    const commaIdx = rawDataUrl.indexOf(',');
    const dataBase64 = commaIdx >= 0 ? rawDataUrl.slice(commaIdx + 1) : '';
    return {
      id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: file.name || 'photo.gif',
      mimeType: 'image/gif',
      dataBase64,
      previewUrl: rawDataUrl,
      sizeBytes: file.size,
    };
  }

  const img = await loadImageElement(rawDataUrl);
  const srcW = img.naturalWidth || img.width || 1;
  const srcH = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(srcW, srcH));
  const targetW = Math.max(1, Math.round(srcW * scale));
  const targetH = Math.max(1, Math.round(srcH * scale));

  // If already compact PNG/WebP/JPEG and within dimension bounds, keep original
  if (scale === 1 && file.size <= 350_000 && ALLOWED_MIME_TYPES.has(mime)) {
    const commaIdx = rawDataUrl.indexOf(',');
    const dataBase64 = commaIdx >= 0 ? rawDataUrl.slice(commaIdx + 1) : '';
    return {
      id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: file.name || 'photo.jpg',
      mimeType: mime,
      dataBase64,
      previewUrl: rawDataUrl,
      sizeBytes: file.size,
    };
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas unavailable for image preparation.');
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const safeName = (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg';
  return canvasToChatAttachment(canvas, safeName);
}

export function formatAttachmentSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

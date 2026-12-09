import { VALIDATION_LIMITS } from '../types';

export interface CompressedImageResult {
  dataUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
}

function estimateBase64Bytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return dataUrl.length;
  const b64 = dataUrl.slice(commaIdx + 1);
  return Math.floor((b64.length * 3) / 4);
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read the selected image file.'));
    };
    img.src = objectUrl;
  });
}

export async function compressImageToJpeg(
  file: File,
  options: { maxWidth?: number; quality?: number } = {}
): Promise<CompressedImageResult> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (JPEG, PNG, or WebP).');
  }

  const maxWidth = options.maxWidth ?? 1024;
  const initialQuality = options.quality ?? 0.72;

  const img = await loadImageFromFile(file);
  const naturalWidth = Math.max(1, img.naturalWidth || img.width || 1);
  const naturalHeight = Math.max(1, img.naturalHeight || img.height || 1);

  const scale = naturalWidth > maxWidth ? maxWidth / naturalWidth : 1;
  let targetWidth = Math.max(1, Math.round(naturalWidth * scale));
  let targetHeight = Math.max(1, Math.round(naturalHeight * scale));

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Image compression canvas is unavailable on this device.');
  }

  const renderAt = (w: number, h: number, q: number): string => {
    canvas.width = w;
    canvas.height = h;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', q);
  };

  let quality = initialQuality;
  let dataUrl = renderAt(targetWidth, targetHeight, quality);

  // Target ~150 KB and guarantee strict Firestore document compliance (<= 450 KB)
  while (
    (estimateBase64Bytes(dataUrl) > 185000 ||
      dataUrl.length > VALIDATION_LIMITS.ATTACHMENT_DATA_URL_MAX) &&
    quality > 0.36
  ) {
    quality = Math.max(0.35, quality - 0.1);
    dataUrl = renderAt(targetWidth, targetHeight, quality);
  }

  if (dataUrl.length > VALIDATION_LIMITS.ATTACHMENT_DATA_URL_MAX) {
    targetWidth = Math.max(320, Math.round(targetWidth * 0.75));
    targetHeight = Math.max(320, Math.round(targetHeight * 0.75));
    dataUrl = renderAt(targetWidth, targetHeight, 0.5);
  }

  if (dataUrl.length > VALIDATION_LIMITS.ATTACHMENT_DATA_URL_MAX) {
    throw new Error('Image is still too large after compression. Please pick a smaller photo.');
  }

  return {
    dataUrl,
    width: targetWidth,
    height: targetHeight,
    sizeBytes: estimateBase64Bytes(dataUrl),
  };
}

import type { CleanPhotoResult, ShareOutcome } from '../types';

function toShareFile(photo: CleanPhotoResult): File {
  return new File([photo.blob], photo.exportFilename, {
    type: 'image/jpeg',
    lastModified: 0,
  });
}

export function canShareCleanPhoto(photo: CleanPhotoResult): boolean {
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    return navigator.canShare({ files: [toShareFile(photo)] });
  } catch {
    return false;
  }
}

export async function shareCleanPhoto(photo: CleanPhotoResult): Promise<ShareOutcome> {
  if (!canShareCleanPhoto(photo)) {
    return 'unsupported';
  }
  try {
    await navigator.share({
      files: [toShareFile(photo)],
    });
    return 'shared';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    return 'unsupported';
  }
}

export function saveCleanPhoto(photo: CleanPhotoResult): void {
  const link = document.createElement('a');
  link.href = photo.objectUrl;
  link.download = photo.exportFilename;
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

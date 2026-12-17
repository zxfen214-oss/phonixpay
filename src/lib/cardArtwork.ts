type DecodedArtwork = { source: CanvasImageSource; width: number; height: number; release: () => void };
async function decodeArtwork(file: File): Promise<DecodedArtwork> {
  if (typeof createImageBitmap === 'function') {
    try {
      const image = await createImageBitmap(file);
      return { source: image, width: image.width, height: image.height, release: () => image.close() };
    } catch { /* Safari can expose createImageBitmap without supporting this image. */ }
  }
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('This image could not be opened. Choose another PNG, JPEG or WebP image.'));
      image.src = url;
    });
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, release: () => URL.revokeObjectURL(url) };
  } catch (error) { URL.revokeObjectURL(url); throw error; }
}

/** Preserve the full artwork; browsers without WebP encoding may return PNG. */
export async function prepareCardArtwork(file: File): Promise<{ blob: Blob; extension: string }> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 10 * 1024 * 1024) throw new Error('Choose a PNG, JPEG or WebP image under 10 MB.');
  const decoded = await decodeArtwork(file);
  try {
    if (!decoded.width || !decoded.height) throw new Error('This image could not be opened.');
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image processing is unavailable in this browser.');
    const maxSide = Math.min(1200, Math.max(decoded.width, decoded.height));
    // Downsize large, detailed PNG fallbacks until they meet the storage limit.
    for (let side = maxSide; side >= Math.min(maxSide, 320); side = Math.floor(side * 0.75)) {
      const scale = side / Math.max(decoded.width, decoded.height);
      canvas.width = Math.max(1, Math.round(decoded.width * scale));
      canvas.height = Math.max(1, Math.round(decoded.height * scale));
      context.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.86));
      const extension = blob && ({ 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg' } as Record<string, string>)[blob.type];
      if (blob && extension && blob.size <= 1024 * 1024) return { blob, extension };
    }
    throw new Error('This artwork is too large after resizing. Choose a smaller image.');
  } finally { decoded.release(); }
}

/**
 * Shrinks a camera photo to a small JPEG before upload: a phone selfie is several MB,
 * which is slow on site 3G; 640 px on the long side at quality 0.7 is about 50–120 KB
 * and still shows a face clearly. EXIF rotation is applied by createImageBitmap.
 */
export async function shrinkPhoto(file: Blob, maxSide = 640, quality = 0.7): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not read the photo');
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Could not read the photo'))),
        'image/jpeg',
        quality,
      ),
    );
  } finally {
    bitmap.close();
  }
}

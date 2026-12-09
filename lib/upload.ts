// ═══════════════════════════════════════════════════════════════
// STANDARD.Rent — Cloudinary Image Upload Service
// Gracefully handles missing env vars — throws descriptive error
// ═══════════════════════════════════════════════════════════════

import { v2 as cloudinary } from 'cloudinary';

if (process.env.CLOUDINARY_CLOUD_NAME) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
} else {
  console.warn(
    '[UPLOAD] CLOUDINARY_CLOUD_NAME not set — image uploads will fail.'
  );
}

export interface UploadResult {
  url: string;
  publicId: string;
}

export async function uploadImage(
  buffer: Buffer,
  folder = 'products'
): Promise<UploadResult> {
  if (!process.env.CLOUDINARY_CLOUD_NAME) {
    throw new Error('CLOUDINARY_CLOUD_NAME not configured');
  }

  // Block SVG uploads (stored XSS risk — SVG can contain embedded JavaScript)
  const isSvg = buffer.toString('utf-8', 0, Math.min(256)).includes('<svg');
  if (isSvg) {
    throw new Error('SVG files are not allowed for security reasons');
  }

  return new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        { folder, resource_type: 'image' },
        (error, result) => {
          if (error) return reject(error);
          resolve({
            url: result!.secure_url,
            publicId: result!.public_id,
          });
        }
      )
      .end(buffer);
  });
}

export async function deleteImage(publicId: string): Promise<void> {
  if (!process.env.CLOUDINARY_CLOUD_NAME) {
    console.warn('[UPLOAD] Cannot delete — Cloudinary not configured');
    return;
  }
  await cloudinary.uploader.destroy(publicId);
  console.warn('[UPLOAD] Deleted:', publicId);
}

/**
 * Upload a base64 data URL image to Cloudinary
 * Returns { url, publicId } on success
 */
export async function uploadBase64Image(
  dataUrl: string,
  folder = 'verification'
): Promise<UploadResult> {
  if (!process.env.CLOUDINARY_CLOUD_NAME) {
    throw new Error('CLOUDINARY_CLOUD_NAME not configured');
  }

  // Validate data URL format
  if (!dataUrl.startsWith('data:image/')) {
    throw new Error('Invalid data URL format');
  }

  // Block SVG explicitly
  const ALLOWED_MIME_PREFIXES = [
    'data:image/jpeg',
    'data:image/png',
    'data:image/webp',
    'data:image/gif',
  ];
  if (!ALLOWED_MIME_PREFIXES.some((prefix) => dataUrl.startsWith(prefix))) {
    throw new Error('Unsupported image format');
  }

  // Convert base64 to buffer
  const base64Data = dataUrl.split(',')[1];
  const buffer = Buffer.from(base64Data, 'base64');

  // Check size (max 5MB)
  if (buffer.length > 5 * 1024 * 1024) {
    throw new Error('Image too large (max 5MB)');
  }

  return uploadImage(buffer, folder);
}

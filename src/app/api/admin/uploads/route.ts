import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { adminError, adminJson, readJsonBody, requireAdmin } from '@/lib/admin/guard';
import { MAX_IMAGE_BYTES } from '@/lib/imageSniff';
import { uploadMode } from '@/lib/uploadMode';
import { isRecord } from '@/types/commerce';

export const dynamic = 'force-dynamic';

// The browser sends the file straight to Vercel Blob (no 4.5 MB function body limit); this route
// only hands a signed-in admin a short-lived token for one picture. Called by upload() from
// '@vercel/blob/client' with handleUploadUrl '/api/admin/uploads' and the x-csrf-token header.
const PATHNAME_RE = /^products\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;
const TOKEN_TTL_MS = 10 * 60 * 1000;

class BadPath extends Error {}

export async function POST(request: Request) {
  const guard = await requireAdmin(request, true);
  if (!guard.ok) return guard.response;
  if (uploadMode() !== 'blob') return adminError('Blob uploads are not set up (BLOB_READ_WRITE_TOKEN).', 404);

  const body = await readJsonBody(request);
  // Only token requests: no upload-completed callback is used, so that event is never accepted.
  if (!isRecord(body) || body.type !== 'blob.generate-client-token' || !isRecord(body.payload)) {
    return adminError('Invalid upload request.', 400);
  }
  try {
    const result = await handleUpload({
      body: body as unknown as HandleUploadBody,
      request,
      onBeforeGenerateToken: async (pathname) => {
        if (!PATHNAME_RE.test(pathname)) throw new BadPath();
        return {
          allowedContentTypes: ['image/jpeg', 'image/png', 'image/webp'],
          maximumSizeInBytes: MAX_IMAGE_BYTES,
          addRandomSuffix: true,
          allowOverwrite: false,
          cacheControlMaxAge: 31536000,
          validUntil: Date.now() + TOKEN_TTL_MS
        };
      }
    });
    return adminJson(result);
  } catch (err: unknown) {
    if (err instanceof BadPath) return adminError('Picture name must be products/<uuid>.jpg|png|webp.', 400);
    return adminError('Uploads are unavailable right now. Please try again in a moment.', 503);
  }
}

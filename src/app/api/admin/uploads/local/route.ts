import crypto from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { adminError, adminJson, requireAdmin } from '@/lib/admin/guard';
import { IMAGE_MIME, MAX_IMAGE_BYTES, sniffImage } from '@/lib/imageSniff';
import { localUploadsDir } from '@/lib/localUploads';
import { uploadMode } from '@/lib/uploadMode';

export const dynamic = 'force-dynamic';

// Dev-only fallback (no BLOB_READ_WRITE_TOKEN, not on Vercel): the raw file is the body,
// Content-Type image/jpeg | image/png | image/webp, and it must match the file's real bytes.
export async function POST(request: Request) {
  const guard = await requireAdmin(request, true);
  if (!guard.ok) return guard.response;
  if (process.env.VERCEL || uploadMode() !== 'local') return adminError('Local uploads are off here.', 404);

  const claimed = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (Number(request.headers.get('content-length') ?? '0') > MAX_IMAGE_BYTES) return adminError('Pictures can be at most 10 MB.', 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length === 0) return adminError('No file was sent.', 400);
  if (bytes.length > MAX_IMAGE_BYTES) return adminError('Pictures can be at most 10 MB.', 413);
  const kind = sniffImage(bytes);
  if (!kind || IMAGE_MIME[kind] !== claimed) return adminError('Only JPG, PNG or WebP pictures can be uploaded.', 415);

  const name = `${crypto.randomUUID()}.${kind}`;
  const dir = localUploadsDir();
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), bytes, { flag: 'wx' });
  return adminJson({ ok: true as const, url: `/api/uploads/${name}` }, 201);
}

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { IMAGE_MIME, type ImageKind } from '@/lib/imageSniff';
import { UPLOAD_NAME_RE, localUploadsDir } from '@/lib/localUploads';

export const dynamic = 'force-dynamic';

const notFound = (): Response => new Response('Not found', { status: 404 });

// Serves dev-only local uploads on the Mac. On Vercel pictures live on Vercel Blob, so this is always 404 there.
export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  if (process.env.VERCEL) return notFound();
  const { name } = await params;
  const m = UPLOAD_NAME_RE.exec(name);
  if (!m) return notFound();
  let bytes: Buffer;
  try {
    bytes = await fs.readFile(path.join(localUploadsDir(), name));
  } catch {
    return notFound();
  }
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': IMAGE_MIME[m[1] as ImageKind],
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=31536000, immutable'
    }
  });
}

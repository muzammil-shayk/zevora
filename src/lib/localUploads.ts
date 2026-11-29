import path from 'node:path';
import { getLocalDataDir } from '@/lib/store';

// Dev-only picture store for the Mac (.data/uploads). Never on Vercel: uploadMode() is 'none' or 'blob' there.
export const UPLOAD_NAME_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

export function localUploadsDir(): string {
  return path.join(getLocalDataDir(), 'uploads');
}

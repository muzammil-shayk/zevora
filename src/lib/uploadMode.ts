// blob = Vercel Blob client upload (BLOB_READ_WRITE_TOKEN set); local = files in .data/uploads,
// only off Vercel (the Mac); none = on Vercel without a Blob token (uploads refused).
export type UploadMode = 'blob' | 'local' | 'none';

export function uploadMode(): UploadMode {
  if (process.env.BLOB_READ_WRITE_TOKEN?.trim()) return 'blob';
  return process.env.VERCEL ? 'none' : 'local';
}

'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { MAX_PICTURE_BYTES, downscaleSteps, encodeTypeFor, fitWithin, moveItem, pictureProblem, type PictureDraft } from '@/lib/adminUi';
import { useAdmin, type AdminSessionInfo } from './adminApi';
import { AdminIcon } from './AdminIcon';

const MAX_PICTURES = 8;

interface Pending {
  key: string;
  name: string;
  preview: string;
  progress: number;
  stage: 'preparing' | 'uploading' | 'failed';
  error: string;
  // Failed only because the session ran out: sent again by itself after the owner signs in.
  signedOut: boolean;
}

interface PictureManagerProps {
  pictures: PictureDraft[];
  onChange: (update: (pictures: PictureDraft[]) => PictureDraft[]) => void;
  invalid: boolean;
  onBusyChange: (busy: boolean) => void;
}

type UploadError = Error & { status?: number };

function failure(message: string, status = 0): UploadError {
  return Object.assign(new Error(message), { status });
}

function extFor(type: string): string {
  return type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(failure('Could not prepare this picture.'))), type, quality));
}

// Phone photos are 4000+ px with camera and GPS data inside. Redraw at most 2000 px on the long side:
// the browser applies the EXIF rotation when it decodes, and a canvas export carries no metadata.
async function shrinkPicture(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw failure('Could not open this picture. Save it again as JPG and try once more.');
    }
    const from = { width: img.naturalWidth, height: img.naturalHeight };
    let source: HTMLImageElement | HTMLCanvasElement = img;
    for (const step of downscaleSteps(from, fitWithin(from.width, from.height))) {
      const canvas = document.createElement('canvas');
      canvas.width = step.width;
      canvas.height = step.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw failure('Could not prepare this picture.');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, 0, 0, step.width, step.height);
      source = canvas;
    }
    const canvas = source as HTMLCanvasElement;
    const type = encodeTypeFor(file.type);
    let blob = await canvasBlob(canvas, type, 0.88);
    // A busy PNG can stay large; WebP keeps its transparency at a fraction of the size.
    if (blob.size > MAX_PICTURE_BYTES && type === 'image/png') blob = await canvasBlob(canvas, 'image/webp', 0.9);
    if (blob.size > MAX_PICTURE_BYTES) throw failure('This picture is still larger than 10 MB after shrinking. Use a smaller picture.');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Local mode: raw bytes to the Mac store. XHR (not fetch) so the bar can show progress.
function uploadLocal(file: Blob, csrfToken: string, onProgress: (pct: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/admin/uploads/local');
    xhr.setRequestHeader('content-type', file.type);
    xhr.setRequestHeader('x-csrf-token', csrfToken);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onerror = () => reject(failure('Upload failed. Check the internet connection and try again.'));
    xhr.onload = () => {
      let data: { ok?: boolean; url?: string; error?: string } = {};
      try {
        data = JSON.parse(xhr.responseText) as typeof data;
      } catch {
        // keep the status message
      }
      if (xhr.status === 201 && data.ok && data.url) resolve(data.url);
      else reject(failure(data.error || 'Upload failed, try again.', xhr.status));
    };
    xhr.send(file);
  });
}

async function uploadBlob(file: Blob, csrfToken: string, onProgress: (pct: number) => void): Promise<string> {
  const { upload } = await import('@vercel/blob/client');
  try {
    const blob = await upload(`products/${crypto.randomUUID()}.${extFor(file.type)}`, file, {
      access: 'public',
      handleUploadUrl: '/api/admin/uploads',
      headers: { 'x-csrf-token': csrfToken },
      contentType: file.type,
      onUploadProgress: ({ percentage }) => onProgress(Math.round(percentage))
    });
    return blob.url;
  } catch {
    // upload() hides the token route's status: ask the session route whether the sign-in ran out.
    const res = await fetch('/api/admin/session', { cache: 'no-store' }).catch(() => null);
    throw failure('Upload failed, try again.', res?.status === 401 ? 401 : 0);
  }
}

function uploadOne(file: Blob, session: AdminSessionInfo, onProgress: (pct: number) => void): Promise<string> {
  return session.uploadMode === 'blob' ? uploadBlob(file, session.csrfToken, onProgress) : uploadLocal(file, session.csrfToken, onProgress);
}

export function PictureManager({ pictures, onChange, invalid, onBusyChange }: PictureManagerProps) {
  const { session, signedOut } = useAdmin();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const previews = useRef<string[]>([]);
  // Picked files and their shrunk copies stay here until they are uploaded, so a failed one can be sent again.
  const sources = useRef(new Map<string, { file: File; ready?: Blob }>());

  const uploading = pending.some((p) => p.stage !== 'failed');
  useEffect(() => onBusyChange(uploading), [uploading, onBusyChange]);
  useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const room = MAX_PICTURES - pictures.length - pending.filter((p) => p.stage !== 'failed').length;
  const patch = (key: string, change: Partial<Pending>): void => setPending((list) => list.map((p) => (p.key === key ? { ...p, ...change } : p)));

  const send = async (key: string, current: AdminSessionInfo): Promise<void> => {
    const source = sources.current.get(key);
    if (!source) return;
    try {
      if (!source.ready) {
        patch(key, { stage: 'preparing', error: '', signedOut: false });
        source.ready = await shrinkPicture(source.file);
      }
      patch(key, { stage: 'uploading', progress: 0, error: '', signedOut: false });
      const url = await uploadOne(source.ready, current, (progress) => patch(key, { progress }));
      sources.current.delete(key);
      setPending((list) => list.filter((p) => p.key !== key));
      onChange((pics) => [...pics, { key, url, label: '' }]);
    } catch (e) {
      const err = e as UploadError;
      const out = err.status === 401;
      if (out) signedOut();
      patch(key, { stage: 'failed', signedOut: out, error: out ? 'You were signed out. It uploads again by itself once you sign in.' : err.message });
    }
  };

  // After the sign-in box, the new token arrives: resend what failed only because the session ran out.
  const lastToken = useRef(session.csrfToken);
  useEffect(() => {
    if (lastToken.current === session.csrfToken) return;
    lastToken.current = session.csrfToken;
    pending.filter((p) => p.signedOut).forEach((p) => void send(p.key, session));
  }, [session.csrfToken]);

  const addFiles = (files: File[]): void => {
    const notes: string[] = [];
    const ok: File[] = [];
    for (const f of files) {
      const problem = pictureProblem(f);
      if (problem) notes.push(problem);
      else ok.push(f);
    }
    if (ok.length > room) notes.push(`A ring can have ${MAX_PICTURES} pictures. ${ok.length - Math.max(room, 0)} were left out.`);
    setProblems(notes);
    for (const file of ok.slice(0, Math.max(room, 0))) {
      const key = crypto.randomUUID();
      const preview = URL.createObjectURL(file);
      previews.current.push(preview);
      sources.current.set(key, { file });
      setPending((list) => [...list, { key, name: file.name, preview, progress: 0, stage: 'preparing', error: '', signedOut: false }]);
      void send(key, session);
    }
  };

  const dismiss = (key: string): void => {
    sources.current.delete(key);
    setPending((list) => list.filter((x) => x.key !== key));
  };

  if (session.uploadMode === 'none') {
    return (
      <div className="adm-msg adm-msg--warn">
        <AdminIcon name="alert" />
        <span>Picture uploads are not set up on this server yet. Existing pictures stay; ask your developer to connect picture storage.</span>
      </div>
    );
  }

  return (
    <div className="adm-pictures" aria-describedby={`${id}-help`}>
      <p id={`${id}-help`} className="adm-muted adm-help">
        The first picture is the main one in the shop. JPG, PNG or WebP, up to {MAX_PICTURES} pictures. Large photos are shrunk to 2000 px and their camera and location data removed before upload.
      </p>
      <ul className="adm-pic-grid">
        {pictures.map((pic, i) => (
          <li key={pic.key} className="adm-pic">
            <div className="adm-pic-frame">
              <img src={pic.url} alt={pic.label || `Picture ${i + 1}`} />
              {i === 0 && <span className="adm-pic-badge">Main</span>}
            </div>
            <label className="sr-only" htmlFor={`${id}-label-${pic.key}`}>
              Label for picture {i + 1}
            </label>
            <input
              id={`${id}-label-${pic.key}`}
              className="adm-pic-label"
              placeholder="Label (optional), e.g. On hand"
              maxLength={60}
              value={pic.label}
              onChange={(e) => {
                const label = e.target.value;
                onChange((pics) => pics.map((p) => (p.key === pic.key ? { ...p, label } : p)));
              }}
            />
            <div className="adm-pic-tools">
              <button type="button" className="adm-icon-btn" aria-label={`Move picture ${i + 1} earlier`} disabled={i === 0} onClick={() => onChange((pics) => moveItem(pics, i, i - 1))}>
                <AdminIcon name="left" />
              </button>
              <button
                type="button"
                className="adm-icon-btn"
                aria-label={`Move picture ${i + 1} later`}
                disabled={i === pictures.length - 1}
                onClick={() => onChange((pics) => moveItem(pics, i, i + 1))}
              >
                <AdminIcon name="right" />
              </button>
              <button type="button" className="adm-icon-btn adm-icon-btn--danger" aria-label={`Remove picture ${i + 1}`} onClick={() => onChange((pics) => pics.filter((p) => p.key !== pic.key))}>
                <AdminIcon name="trash" />
              </button>
            </div>
          </li>
        ))}
        {pending.map((p) => (
          <li key={p.key} className={`adm-pic is-pending${p.stage === 'failed' ? ' is-error' : ''}`}>
            <div className="adm-pic-frame">
              <img src={p.preview} alt="" />
            </div>
            {p.stage === 'failed' ? (
              <div className="adm-pic-status">
                <p className="adm-pic-error" role="alert">
                  {p.name}: {p.error}
                </p>
                <div className="adm-pic-tools">
                  {!p.signedOut && (
                    <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => void send(p.key, session)}>
                      Try again
                    </button>
                  )}
                  <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => dismiss(p.key)}>
                    Dismiss
                  </button>
                </div>
              </div>
            ) : p.stage === 'preparing' ? (
              <div className="adm-pic-status">
                <span className="adm-muted" role="status">
                  <span className="adm-spinner" aria-hidden="true" /> Preparing…
                </span>
              </div>
            ) : (
              <div className="adm-pic-status">
                <progress max={100} value={p.progress} aria-label={`Uploading ${p.name}`} />
                <span className="adm-muted">Uploading {p.progress}%</span>
              </div>
            )}
          </li>
        ))}
        {room > 0 && (
          <li className="adm-pic adm-pic--add">
            <button type="button" className={`adm-pic-add${invalid ? ' is-invalid' : ''}`} onClick={() => input.current?.click()}>
              <AdminIcon name="upload" />
              <span>{pictures.length === 0 ? 'Add pictures' : 'Add more'}</span>
            </button>
          </li>
        )}
      </ul>
      <input
        ref={input}
        id={`${id}-file`}
        className="sr-only"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          addFiles(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
      {problems.length > 0 && (
        <div className="adm-msg adm-msg--error" role="alert">
          <span>{problems.join(' ')}</span>
        </div>
      )}
    </div>
  );
}

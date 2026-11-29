'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminContext, AdminApiError, adminFetch, type AdminContextValue, type AdminSessionInfo } from './adminApi';
import { AdminIcon } from './AdminIcon';
import { AdminLogo } from './AdminLogo';
import { OrdersPanel } from './OrdersPanel';
import { ProductsPanel } from './ProductsPanel';
import { ReviewsPanel } from './ReviewsPanel';
import { SignInForm } from './SignInForm';
import { discardUnsavedWork, hasUnsavedWork } from '@/lib/adminUi';

const TABS = [
  { id: 'products', label: 'Rings' },
  { id: 'orders', label: 'Orders' },
  { id: 'reviews', label: 'Reviews' }
] as const;
type TabId = (typeof TABS)[number]['id'];

function tabFromHash(): TabId {
  const hash = typeof window === 'undefined' ? '' : window.location.hash.slice(1);
  return TABS.some((t) => t.id === hash) ? (hash as TabId) : 'products';
}

function toLogin(): void {
  window.location.replace(`/admin/login?next=${encodeURIComponent(`/admin${window.location.hash}`)}`);
}

export function AdminApp() {
  const [session, setSession] = useState<AdminSessionInfo | null>(null);
  const [loadError, setLoadError] = useState('');
  const [expired, setExpired] = useState(false);
  const [tab, setTab] = useState<TabId | null>(null);
  // A tab mounts on first visit and then stays mounted (hidden), so switching never throws away typing or uploads.
  const [opened, setOpened] = useState<ReadonlySet<TabId>>(() => new Set());
  const returnFocus = useRef<HTMLElement | null | undefined>(undefined);
  // Last control the owner focused: a Save button that turned disabled while saving has already lost focus.
  const lastFocus = useRef<HTMLElement | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const sessionRef = useRef<AdminSessionInfo | null>(null);
  sessionRef.current = session;

  // Remember the focused control before the sign-in box takes focus (its autoFocus runs in the same commit).
  const expire = useCallback(() => {
    if (returnFocus.current === undefined) {
      const active = document.activeElement;
      returnFocus.current = active instanceof HTMLElement && active !== document.body ? active : lastFocus.current;
    }
    setExpired(true);
  }, []);

  const loadSession = useCallback(async () => {
    setLoadError('');
    try {
      const res = await fetch('/api/admin/session', { cache: 'no-store' });
      if (res.status === 401 || res.status === 503) return toLogin();
      const data = (await res.json()) as { ok: boolean } & AdminSessionInfo;
      if (!data.ok) throw new Error('bad session answer');
      setSession({ username: data.username, csrfToken: data.csrfToken, expiresAt: data.expiresAt, uploadMode: data.uploadMode });
    } catch {
      setLoadError('Could not reach the shop. Check the internet connection and try again.');
    }
  }, []);

  useEffect(() => {
    if (tab) setOpened((set) => (set.has(tab) ? set : new Set(set).add(tab)));
  }, [tab]);

  // Remember where the owner was when the sign-in box opened; go back there once it closes.
  useEffect(() => {
    if (expired || returnFocus.current === undefined) return;
    const target = returnFocus.current;
    returnFocus.current = undefined;
    requestAnimationFrame(() => (target?.isConnected ? target : document.getElementById('admin-main'))?.focus({ preventScroll: true }));
  }, [expired]);

  useEffect(() => {
    const track = (e: FocusEvent) => {
      if (e.target instanceof HTMLElement && !e.target.closest('.adm-dialog')) lastFocus.current = e.target;
    };
    document.addEventListener('focusin', track);
    return () => document.removeEventListener('focusin', track);
  }, []);

  useEffect(() => {
    setTab(tabFromHash());
    const onHash = () => setTab(tabFromHash());
    window.addEventListener('hashchange', onHash);
    void loadSession();
    return () => window.removeEventListener('hashchange', onHash);
  }, [loadSession]);

  // The session lasts 8 h: when it runs out, ask for the password again over the open screen.
  useEffect(() => {
    if (!session || expired) return;
    const ms = session.expiresAt - Date.now();
    if (ms <= 0) {
      expire();
      return;
    }
    const timer = window.setTimeout(expire, Math.min(ms, 2_147_000_000));
    return () => window.clearTimeout(timer);
  }, [session, expired, expire]);

  const signedOut = expire;

  const call = useCallback(async <T,>(path: string, method = 'GET', body?: unknown): Promise<T> => {
    try {
      return await adminFetch<T>(path, sessionRef.current?.csrfToken ?? '', method, body);
    } catch (error) {
      if (error instanceof AdminApiError && error.status === 401) expire();
      if (error instanceof AdminApiError && error.status === 503 && /not set up/i.test(error.message)) toLogin();
      throw error;
    }
  }, [expire]);

  const value = useMemo<AdminContextValue | null>(() => (session ? { session, call, signedOut } : null), [session, call, signedOut]);

  const pickTab = (id: TabId): void => {
    setTab(id);
    window.history.replaceState(null, '', `#${id}`);
  };

  const signOut = async (): Promise<void> => {
    if (hasUnsavedWork(window)) {
      if (!window.confirm('Sign out without saving? Your changes will be lost.')) return;
      discardUnsavedWork();
    }
    setSigningOut(true);
    try {
      await fetch('/api/admin/logout', { method: 'POST' });
    } finally {
      window.location.replace('/admin/login');
    }
  };

  if (!value) {
    return (
      <main className="adm-login">
        <div className="adm-login-card">
          <AdminLogo />
          {loadError ? (
            <>
              <p className="adm-msg adm-msg--error" role="alert">
                {loadError}
              </p>
              <button type="button" className="adm-btn adm-btn--primary adm-btn--block" onClick={() => void loadSession()}>
                Try again
              </button>
            </>
          ) : (
            <p className="adm-muted" role="status">
              <span className="adm-spinner" aria-hidden="true" /> Opening the admin…
            </p>
          )}
        </div>
      </main>
    );
  }

  return (
    <AdminContext.Provider value={value}>
      <header className="adm-top" inert={expired}>
        <div className="adm-top-row">
          <a href="/admin" className="adm-top-brand" aria-label="ZEVORA shop admin, home">
            <AdminLogo />
            <span className="adm-top-label">Admin</span>
          </a>
          <div className="adm-top-actions">
            <a href="/" className="adm-btn adm-btn--ghost adm-btn--sm" target="_blank" rel="noopener">
              View shop
            </a>
            <button type="button" className="adm-btn adm-btn--ghost adm-btn--sm" onClick={() => void signOut()} disabled={signingOut}>
              <AdminIcon name="logout" />
              <span>{signingOut ? 'Signing out…' : 'Sign out'}</span>
            </button>
          </div>
        </div>
        <nav className="adm-tabs" aria-label="Admin sections">
          {TABS.map((t) => (
            <a
              key={t.id}
              href={`#${t.id}`}
              className="adm-tab"
              aria-current={tab === t.id ? 'page' : undefined}
              onClick={(e) => {
                e.preventDefault();
                pickTab(t.id);
              }}
            >
              {t.label}
            </a>
          ))}
        </nav>
      </header>

      <main className="adm-main" id="admin-main" tabIndex={-1} inert={expired}>
        {opened.has('products') && (
          <div hidden={tab !== 'products'}>
            <ProductsPanel />
          </div>
        )}
        {opened.has('orders') && (
          <div hidden={tab !== 'orders'}>
            <OrdersPanel />
          </div>
        )}
        {opened.has('reviews') && (
          <div hidden={tab !== 'reviews'}>
            <ReviewsPanel />
          </div>
        )}
      </main>

      {expired && (
        <div className="adm-overlay">
          <div className="adm-dialog" role="dialog" aria-modal="true" aria-labelledby="adm-resign-title">
            <h2 id="adm-resign-title">Please sign in again</h2>
            <p className="adm-muted">
              For safety you are signed out after 8 hours. Anything you were typing is still here: sign in, then press Save again.
            </p>
            <SignInForm
              initialUsername={session?.username ?? ''}
              submitLabel="Sign in and continue"
              focusPassword
              onDisabled={toLogin}
              onSignedIn={(info) => {
                setSession((s) => (s ? { ...s, ...info } : s));
                setExpired(false);
              }}
            />
          </div>
        </div>
      )}
    </AdminContext.Provider>
  );
}

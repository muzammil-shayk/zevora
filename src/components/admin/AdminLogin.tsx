'use client';

import { useEffect, useState } from 'react';
import { safeNext } from '@/lib/adminUi';
import { AdminLogo } from './AdminLogo';
import { SignInForm } from './SignInForm';

type View = 'checking' | 'form' | 'disabled' | 'unreachable';

export function AdminLogin({ next }: { next: string }) {
  const [view, setView] = useState<View>('checking');
  const target = safeNext(next);

  useEffect(() => {
    let live = true;
    fetch('/api/admin/session', { cache: 'no-store' })
      .then(async (res) => {
        if (!live) return;
        if (res.ok) window.location.replace(target);
        else if (res.status === 503) {
          const data = (await res.json().catch(() => null)) as { disabled?: boolean } | null;
          setView(data?.disabled ? 'disabled' : 'form');
        } else setView('form');
      })
      .catch(() => live && setView('unreachable'));
    return () => {
      live = false;
    };
  }, [target]);

  return (
    <main className="adm-login">
      <div className="adm-login-card">
        <AdminLogo />
        <h1 className="adm-login-title">Shop admin</h1>
        {view === 'checking' && (
          <p className="adm-muted" role="status">
            <span className="adm-spinner" aria-hidden="true" /> Checking…
          </p>
        )}
        {view === 'form' && (
          <>
            <p className="adm-muted">Sign in to manage rings, orders and reviews.</p>
            <SignInForm onSignedIn={() => window.location.replace(target)} onDisabled={() => setView('disabled')} />
          </>
        )}
        {view === 'disabled' && (
          <div className="adm-msg adm-msg--warn" role="alert">
            <strong>The admin is not set up yet.</strong> The admin username, password and secret are missing on the
            server. Ask your developer to add them, then reload this page.
          </div>
        )}
        {view === 'unreachable' && (
          <div className="adm-msg adm-msg--error" role="alert">
            Could not reach the shop. Check the internet connection, then{' '}
            <button type="button" className="adm-link" onClick={() => window.location.reload()}>
              reload the page
            </button>
            .
          </div>
        )}
        <a className="adm-link adm-login-back" href="/">
          Back to the shop
        </a>
      </div>
    </main>
  );
}

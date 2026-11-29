'use client';

import { useId, useState, type FormEvent } from 'react';
import { retryAfterText } from '@/lib/adminUi';

export interface SignedIn {
  username: string;
  csrfToken: string;
  expiresAt: number;
}

interface SignInFormProps {
  initialUsername?: string;
  submitLabel?: string;
  onSignedIn: (info: SignedIn) => void;
  onDisabled: () => void;
  focusPassword?: boolean;
}

export function SignInForm({ initialUsername = '', submitLabel = 'Sign in', onSignedIn, onDisabled, focusPassword = false }: SignInFormProps) {
  const id = useId();
  const [username, setUsername] = useState(initialUsername);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (busy) return;
    if (!username.trim() || !password) {
      setError('Enter your username and password.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password })
      });
      const data = (await res.json().catch(() => null)) as
        | { ok: true; username: string; csrfToken: string; expiresAt: number }
        | { ok: false; error?: string; disabled?: boolean }
        | null;
      if (data && data.ok) {
        setPassword('');
        onSignedIn({ username: data.username, csrfToken: data.csrfToken, expiresAt: data.expiresAt });
        return;
      }
      if (res.status === 503 && data && 'disabled' in data && data.disabled) {
        onDisabled();
        return;
      }
      if (res.status === 429) setError(retryAfterText(res.headers.get('retry-after')));
      else if (res.status === 401) setError('Wrong username or password.');
      else if (res.status === 503) setError('Sign-in is not available right now. Please try again in a few minutes.');
      else setError((data && !data.ok && data.error) || 'Sign-in failed. Please try again.');
    } catch {
      setError('Could not reach the shop. Check the internet connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="adm-signin" onSubmit={submit} noValidate>
      <div className="adm-field">
        <label htmlFor={`${id}-user`}>Username</label>
        <input
          id={`${id}-user`}
          name="username"
          autoComplete="username"
          autoFocus={!focusPassword}
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
      </div>
      <div className="adm-field">
        <label htmlFor={`${id}-pass`}>Password</label>
        <input
          id={`${id}-pass`}
          name="password"
          type="password"
          autoComplete="current-password"
          autoFocus={focusPassword}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      {error && (
        <p className="adm-msg adm-msg--error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="adm-btn adm-btn--primary adm-btn--block" disabled={busy}>
        {busy ? 'Signing in…' : submitLabel}
      </button>
    </form>
  );
}

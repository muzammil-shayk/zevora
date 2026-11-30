'use client';

import { useState, type FormEvent } from 'react';
import type { ConciergeApiResponse } from '@/types/commerce';
import { Icon } from '@/components/store/Icons';

export function ConciergeModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [topic, setTopic] = useState('Help choosing a meaningful gift');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [ref, setRef] = useState<string | null>(null);

  if (!isOpen) {
    // Escape and the backdrop close it too: the next visit starts on the form; a half-typed note is kept.
    if (ref !== null || error) {
      setRef(null);
      setError('');
    }
    return null;
  }

  const close = () => {
    setRef(null);
    setError('');
    onClose();
  };

  const submit = async (e: FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    setError('');
    setSending(true);
    try {
      const res = await fetch('/api/concierge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, contact, topic, message })
      });
      const data = (await res.json()) as ConciergeApiResponse;
      if (!data.ok) {
        setError(data.error);
        return;
      }
      setRef(data.inquiryId);
      setName('');
      setContact('');
      setMessage('');
    } catch {
      setError('Unable to reach our concierge right now. Please try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="zv-dialog zv-modal" role="dialog" aria-modal="true" aria-labelledby="conciergeTitle" tabIndex={-1}>
      <div className="zv-modal-bar">
        <button type="button" className="zv-icon-btn" onClick={close} aria-label="Close concierge">
          <Icon name="close" size={22} />
        </button>
      </div>
      <div className="zv-modal-body">
        <p className="zv-eyebrow">ZEVORA Concierge</p>
        <h2 id="conciergeTitle" className="zv-modal-title">
          Ask a Personal Stylist
        </h2>
        <p className="zv-modal-lead">
          Tell us the occasion, finish preference (silver-tone or gold-color steel), or gifting question—we’ll reply from
          info@zevorastores.com.
        </p>
        {ref ? (
          <div className="zv-success">
            <span className="zv-success-mark" aria-hidden="true">
              <Icon name="check" size={26} />
            </span>
            <h3 className="zv-success-title">Thank You — Your Stylist Has Your Note</h3>
            <p className="zv-modal-lead" role="status">
              Inquiry Reference <strong>{ref}</strong> saved. A ZEVORA specialist will reply shortly.
            </p>
            <button type="button" className="zv-btn zv-btn-quiet" onClick={close}>
              Continue Browsing
            </button>
          </div>
        ) : (
          <form className="zv-form" onSubmit={(e) => void submit(e)}>
            {error && (
              <p className="zv-alert" role="alert">
                {error}
              </p>
            )}
            <div className="zv-form-2">
              <label className="zv-field">
                <span>Your Name</span>
                <input type="text" name="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g., Amina" required />
              </label>
              <label className="zv-field">
                <span>Email or WhatsApp</span>
                <input
                  type="text"
                  name="contact"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="0300 1234567 or email"
                  required
                />
              </label>
            </div>
            <label className="zv-field">
              <span>How can we help?</span>
              <select value={topic} onChange={(e) => setTopic(e.target.value)}>
                <option value="Help choosing a meaningful gift">Help choosing a meaningful gift</option>
                <option value="Unsure about ring sizing">Unsure about ring sizing</option>
                <option value="Mixing silver-tone & gold-color steel">Mixing silver-tone &amp; gold-color steel</option>
                <option value="Custom 3-ring set inquiry">Custom 3-ring set inquiry</option>
              </select>
            </label>
            <label className="zv-field">
              <span>Message</span>
              <textarea
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Share any details (finish preference, occasion, recipient style)..."
                required
              />
            </label>
            <button type="submit" className="zv-btn zv-btn-gold zv-btn-block" disabled={sending}>
              {sending ? 'Sending to Stylist...' : 'Send to ZEVORA Stylist'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

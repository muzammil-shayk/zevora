import { NextResponse } from 'next/server';
import { limitRequest } from '@/lib/rateLimit';
import { saveNewsletterSubscriber } from '@/lib/store';
import { isNonEmptyString, isRecord, type NewsletterApiResponse } from '@/types/commerce';

export async function POST(request: Request): Promise<NextResponse<NewsletterApiResponse>> {
  const limited = await limitRequest(request, 'newsletter');
  if (!limited.allowed) {
    return NextResponse.json(
      { ok: false, error: 'Too many sign-ups from this connection. Please wait a few minutes and try again.' },
      { status: 429, headers: { 'Retry-After': String(limited.retryAfterSec) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }

  try {
    if (!isRecord(body) || !isNonEmptyString(body.email)) {
      return NextResponse.json({ ok: false, error: 'Please enter a valid email address.' }, { status: 400 });
    }

    const email = body.email.trim().toLowerCase();
    if (email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ ok: false, error: 'Please enter a valid email address.' }, { status: 400 });
    }

    const { alreadySubscribed } = await saveNewsletterSubscriber(email);
    return NextResponse.json(
      {
        ok: true,
        alreadySubscribed,
        welcomeCode: 'ZEVORA10'
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json({ ok: false, error: 'Unable to save subscription right now.' }, { status: 500 });
  }
}

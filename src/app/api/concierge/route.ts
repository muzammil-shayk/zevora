import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { limitRequest } from '@/lib/rateLimit';
import { sendConciergeEmail } from '@/lib/email/orderMailer';
import { saveConciergeInquiry } from '@/lib/store';
import { isNonEmptyString, isRecord, type ConciergeApiResponse } from '@/types/commerce';

export async function POST(request: Request): Promise<NextResponse<ConciergeApiResponse>> {
  const limited = await limitRequest(request, 'concierge');
  if (!limited.allowed) {
    return NextResponse.json(
      { ok: false, error: 'Too many messages from this connection. Please wait a few minutes and try again.' },
      { status: 429, headers: { 'Retry-After': String(limited.retryAfterSec) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (
    !isRecord(body) ||
    !isNonEmptyString(body.name) ||
    !isNonEmptyString(body.contact) ||
    !isNonEmptyString(body.topic) ||
    !isNonEmptyString(body.message)
  ) {
    return NextResponse.json(
      { ok: false, error: 'Please fill out all fields so our stylist can help you.' },
      { status: 400 }
    );
  }
  const name = body.name.trim();
  const contact = body.contact.trim();
  const topic = body.topic.trim();
  const message = body.message.trim();
  if (name.length > 120 || contact.length > 160 || topic.length > 120 || message.length > 1000) {
    return NextResponse.json(
      { ok: false, error: 'Please shorten your message (up to 1,000 characters) and details.' },
      { status: 400 }
    );
  }

  try {
    const inquiryId = `INQ-${crypto.randomInt(1000, 9999)}`;
    const record = await saveConciergeInquiry({
      inquiryId,
      name,
      contact,
      topic,
      message,
      createdAt: new Date().toISOString()
    });

    await sendConciergeEmail(record);

    return NextResponse.json({ ok: true, inquiryId }, { status: 201 });
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Unable to send your stylist message right now.' },
      { status: 500 }
    );
  }
}

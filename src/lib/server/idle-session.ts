import { createHmac, timingSafeEqual } from 'node:crypto';
import { IDLE_TIMEOUT_MS } from '#lib/session.ts';

export function sessionId(accessToken: string): string | null {
  try {
    const { session_id } = JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString('utf8'));
    return typeof session_id === 'string' && /^[a-f0-9-]{36}$/i.test(session_id) ? session_id : null;
  } catch {
    return null;
  }
}

const sign = (value: string, secret: string) => createHmac('sha256', secret).update(value).digest('base64url');
export const sessionContext = (id: string, secret: string) => sign('imla-session:' + id, secret);

export function issueIdleCookie(id: string, secret: string, now = Date.now()) {
  const expiresAt = now + IDLE_TIMEOUT_MS;
  const payload = id + '.' + expiresAt;
  return { expiresAt, value: payload + '.' + sign(payload, secret) };
}

export function readIdleCookie(value: string | undefined, secret: string, now = Date.now(), allowExpired = false) {
  const match = /^([a-f0-9-]{36})\.(\d{13})\.([\w-]{43})$/i.exec(value ?? '');
  if (!match) return null;
  const [, id, timestamp, signature] = match;
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(sign(id + '.' + timestamp, secret)))) return null;
  const expiresAt = Number(timestamp);
  return (allowExpired || expiresAt > now) && expiresAt <= now + IDLE_TIMEOUT_MS ? { id, expiresAt } : null;
}

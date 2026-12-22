import {
  IMLA_SESSION_SECRET, PUBLIC_SUPABASE_PUBLISHABLE_KEY, PUBLIC_SUPABASE_URL,
  SUPABASE_ANON_KEY, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL
} from '$app/env/private';
import { createServerClient } from '@supabase/ssr';
import { IDLE_TIMEOUT_MS } from '#lib/session.ts';
import { randomBytes } from 'node:crypto';
import { issueIdleCookie, readIdleCookie, sessionContext, sessionId } from '#lib/server/idle-session.ts';
import type { Handle } from '@sveltejs/kit/hooks';

const dev = import.meta.env.DEV;
const devSecret = dev ? randomBytes(32).toString('hex') : '';

export const handle: Handle = async ({ event, resolve }) => {
  const url = PUBLIC_SUPABASE_URL || SUPABASE_URL;
  const key = PUBLIC_SUPABASE_PUBLISHABLE_KEY || SUPABASE_PUBLISHABLE_KEY || SUPABASE_ANON_KEY;
  const secret = IMLA_SESSION_SECRET || devSecret;
  const secure = event.url.protocol === 'https:';
  const cookie = secure ? '__Host-imla-idle' : 'imla-idle-dev';
  const credentialCookie = secure ? '__Host-imla-credential' : 'imla-credential-dev';
  const credentialSecret = sessionContext('credential-setup', secret);
  const cookieOptions = { path: '/', httpOnly: true, sameSite: 'lax' as const, secure };
  const storageKey = url ? 'sb-' + new URL(url).hostname.split('.')[0] + '-auth-token' : '';
  event.locals.supabase = url && key
    ? createServerClient(url, key, {
      cookies: {
        getAll: () => event.cookies.getAll(),
        setAll: (cookies) => {
          for (const { name, value, options } of cookies) {
            event.cookies.set(name, value, { ...options, ...cookieOptions });
          }
        }
      }
    })
    : null;
  const supabase = event.locals.supabase;
  const authReady = Boolean(supabase && secret.length >= 32 && (secure || dev || event.url.hostname === 'localhost' || event.url.hostname === '127.0.0.1'));
  event.locals.authReady = authReady;
  const signedIdle = authReady ? readIdleCookie(event.cookies.get(cookie), secret, Date.now(), true) : null;
  event.locals.browserContext = signedIdle ? sessionContext(signedIdle.id, secret) : null;
  event.locals.activeSession = async () => {
    if (!authReady || !supabase) return null;
    const idle = readIdleCookie(event.cookies.get(cookie), secret);
    if (!idle) return null;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session || sessionId(session.access_token) !== idle.id) return null;
    const { data: { user } } = await supabase.auth.getUser(session.access_token);
    if (!user || idle.expiresAt <= Date.now()) return null;
    const { data: expiresAt, error } = await supabase.rpc('farmapp_session_expiry');
    if (error || typeof expiresAt !== 'number' || expiresAt <= Date.now()) return null;
    return { user, id: idle.id, expiresAt, context: sessionContext(idle.id, secret) };
  };
  const saveActivity = async (id: string, start: boolean) => {
    if (!supabase || !authReady) return null;
    const { data: expiresAt, error } = await supabase.rpc('farmapp_touch_session', { start_session: start });
    if (error || typeof expiresAt !== 'number' || expiresAt <= Date.now()) return null;
    const idle = issueIdleCookie(id, secret, expiresAt - IDLE_TIMEOUT_MS);
    event.cookies.set(cookie, idle.value, cookieOptions);
    if (start) {
      event.cookies.delete(credentialCookie, cookieOptions);
    }
    return expiresAt;
  };
  event.locals.extendActivity = (id) => saveActivity(id, false);
  event.locals.startActivity = async (accessToken) => {
    const id = authReady && sessionId(accessToken);
    return Boolean(id && await saveActivity(id, true));
  };
  event.locals.prepareCredential = async (accessToken) => {
    const id = authReady && sessionId(accessToken);
    if (!id || !supabase) return false;
    const { data: allowed, error } = await supabase.rpc('farmapp_staff_access');
    if (error || allowed !== true) return false;
    event.cookies.delete(cookie, cookieOptions);
    event.cookies.delete(credentialCookie, cookieOptions);
    event.cookies.set(credentialCookie, issueIdleCookie(id, credentialSecret).value, cookieOptions);
    return true;
  };
  event.locals.canSetPassword = async () => {
    if (!authReady || !supabase) return false;
    const pending = readIdleCookie(event.cookies.get(credentialCookie), credentialSecret);
    if (!pending) return false;
    const { data: { session } } = await supabase.auth.getSession();
    if (!session || sessionId(session.access_token) !== pending.id || pending.expiresAt <= Date.now()) return false;
    const { data: { user } } = await supabase.auth.getUser(session.access_token);
    if (!user) return false;
    const { data } = await supabase.rpc('farmapp_staff_access');
    return data === true;
  };
  event.locals.endSession = async (allSessions = false) => {
    try {
      if (supabase) {
        try {
          await supabase.rpc('farmapp_end_session', { all_sessions: allSessions });
        } finally {
          await supabase.auth.signOut({ scope: allSessions ? 'global' : 'local' });
        }
      }
    } catch {
      // Clear local cookies even when the provider cannot be reached.
    } finally {
      event.cookies.delete(cookie, cookieOptions);
      event.cookies.delete(credentialCookie, cookieOptions);
      for (const { name } of event.cookies.getAll()) {
        if (storageKey && (name === storageKey || name.startsWith(storageKey + '.'))) {
          event.cookies.delete(name, cookieOptions);
        }
      }
    }
  };

  const response = await resolve(event);
  const headers = new Headers(response.headers);
  headers.set('cache-control', 'private, no-store');
  headers.set('referrer-policy', 'no-referrer');
  headers.set('x-content-type-options', 'nosniff');
  headers.set('x-frame-options', 'DENY');
  headers.set('permissions-policy', 'camera=(), microphone=(), geolocation=()');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
};

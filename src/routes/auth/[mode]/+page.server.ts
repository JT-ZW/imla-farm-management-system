import { error, fail, redirect } from '@sveltejs/kit';
import { farmDestination } from '#lib/server/auth.ts';
import type { Actions, PageServerLoad } from './$types';

const modes = ['sign-in', 'sign-up', 'forgot-password', 'reset-password'] as const;
type Mode = typeof modes[number];
const isMode = (value: string): value is Mode => modes.some((mode) => mode === value);
const validEmail = (value: string) => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export const load: PageServerLoad = async ({ params, locals, url }) => {
  const { mode } = params;
  if (!isMode(mode)) error(404, 'Authentication page unavailable');
  const next = farmDestination(url.searchParams.get('next'));
  const locked = url.searchParams.get('locked') === '1';
  if (locals.authReady && (mode === 'sign-in' || mode === 'reset-password')) {
    const active = await locals.activeSession();
    if (mode === 'sign-in' && active && !locked) redirect(303, next);
    if (mode === 'reset-password' && !active) redirect(303, '/auth/forgot-password?expired=1');
  }
  return { mode, configured: locals.authReady, next, locked,
    expired: url.searchParams.get('expired') === '1',
    reset: url.searchParams.get('reset') === '1'
  };
};

export const actions: Actions = {
  default: async ({ params, locals, request, url }) => {
    const { mode } = params;
    if (!isMode(mode)) error(404);
    const { supabase } = locals;
    if (!supabase || !locals.authReady) return fail(503, { message: 'Sign-in is unavailable. Try again shortly.' });
    const form = await request.formData();
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    const next = farmDestination(url.searchParams.get('next'));
    if (mode !== 'reset-password' && !validEmail(email)) return fail(400, { email, message: 'Enter a valid email address.' });
    if (mode === 'sign-in') {
      if (!password || password.length > 256) return fail(400, { email, message: 'Enter your password.' });
      const result = await supabase.auth.signInWithPassword({ email, password });
      if (result.error) return fail(400, { email, message: 'Unable to sign in. Check your email, password, and email confirmation.' });
      if (!result.data.session || !locals.startActivity(result.data.session.access_token)) {
        await locals.endSession();
        return fail(503, { email, message: 'Could not start a secure session. Try signing in again.' });
      }
      redirect(303, next);
    }
    if (mode === 'forgot-password') {
      const callback = new URL('/auth/confirm?flow=recovery', url.origin);
      await supabase.auth.resetPasswordForEmail(email, { redirectTo: callback.href });
      return { success: 'If an account exists for that email, a password reset link is on its way.' };
    }
    if (password.length < 8 || password.length > 256) {
      return fail(400, { email, message: 'Choose a password between 8 and 256 characters.' });
    }
    if (mode === 'reset-password') {
      if (!(await locals.activeSession())) redirect(303, '/auth/forgot-password?expired=1');
      const result = await supabase.auth.updateUser({ password });
      if (result.error) return fail(400, { message: 'Could not change the password. Try a different password or request a new link.' });
      await locals.endSession();
      redirect(303, '/auth/sign-in?reset=1');
    }
    const callback = new URL('/auth/confirm', url.origin);
    callback.searchParams.set('next', next);
    const result = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: callback.href } });
    if (result.error && !['user_already_exists', 'email_exists'].includes(result.error.code ?? '')) {
      return fail(400, { email, message: 'Unable to create an account. Try a stronger password or try again later.' });
    }
    if (result.data.session) {
      if (locals.startActivity(result.data.session.access_token)) redirect(303, next);
      await locals.endSession();
      return fail(503, { email, message: 'Account created. Try signing in to start a secure session.' });
    }
    return { success: 'Check your email for a confirmation link. If you already have an account, sign in instead.' };
  }
};

import { error, fail, redirect } from '@sveltejs/kit';
import { farmDestination } from '$lib/server/auth';
import type { Actions, PageServerLoad } from './$types';

const modes = ['sign-in', 'sign-up', 'forgot-password', 'reset-password'] as const;
type Mode = typeof modes[number];
const isMode = (value: string): value is Mode => modes.some((mode) => mode === value);
const validEmail = (value: string) => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export const load: PageServerLoad = async ({ params, locals, url }) => {
  const { mode } = params;
  if (!isMode(mode)) error(404, 'Authentication page unavailable');
  const next = farmDestination(url.searchParams.get('next'));
  if (locals.supabase && (mode === 'sign-in' || mode === 'reset-password')) {
    const { data: { user } } = await locals.supabase.auth.getUser();
    if (mode === 'sign-in' && user) redirect(303, next);
    if (mode === 'reset-password' && !user) redirect(303, '/auth/forgot-password?expired=1');
  }
  return { mode, configured: Boolean(locals.supabase), next,
    expired: url.searchParams.get('expired') === '1',
    reset: url.searchParams.get('reset') === '1'
  };
};

export const actions: Actions = {
  default: async ({ params, locals, request, url }) => {
    const { mode } = params;
    if (!isMode(mode)) error(404);
    const { supabase } = locals;
    if (!supabase) return fail(503, { message: 'Connect Supabase Auth to continue.' });
    const form = await request.formData();
    const email = String(form.get('email') ?? '').trim();
    const password = String(form.get('password') ?? '');
    const next = farmDestination(url.searchParams.get('next'));
    if (mode !== 'reset-password' && !validEmail(email)) return fail(400, { email, message: 'Enter a valid email address.' });
    if (mode === 'sign-in') {
      if (!password || password.length > 256) return fail(400, { email, message: 'Enter your password.' });
      const result = await supabase.auth.signInWithPassword({ email, password });
      if (result.error) return fail(400, { email, message: 'Unable to sign in. Check your email, password, and email confirmation.' });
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
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) redirect(303, '/auth/forgot-password?expired=1');
      const result = await supabase.auth.updateUser({ password });
      if (result.error) return fail(400, { message: 'Could not change the password. Try a different password or request a new link.' });
      const signedOut = await supabase.auth.signOut({ scope: 'local' });
      if (signedOut.error) redirect(303, '/');
      redirect(303, '/auth/sign-in?reset=1');
    }
    const callback = new URL('/auth/confirm', url.origin);
    callback.searchParams.set('next', next);
    const result = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: callback.href } });
    if (result.error && !['user_already_exists', 'email_exists'].includes(result.error.code ?? '')) {
      return fail(400, { email, message: 'Unable to create an account. Try a stronger password or try again later.' });
    }
    if (result.data.session) redirect(303, next);
    return { success: 'Check your email for a confirmation link. If you already have an account, sign in instead.' };
  }
};

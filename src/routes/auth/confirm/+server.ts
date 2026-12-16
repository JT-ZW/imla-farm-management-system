import { redirect } from '@sveltejs/kit';
import { farmDestination } from '$lib/server/auth';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, url }) => {
  const { supabase } = locals;
  const code = url.searchParams.get('code');
  const token_hash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type');
  const recovery = type === 'recovery' || url.searchParams.get('flow') === 'recovery';

  if (supabase) {
    const result = token_hash && (type === 'email' || type === 'recovery')
      ? await supabase.auth.verifyOtp({ token_hash, type })
      : code ? await supabase.auth.exchangeCodeForSession(code) : null;
    if (result && !result.error) {
      if (recovery) redirect(303, '/auth/reset-password');
      redirect(303, farmDestination(url.searchParams.get('next')));
    }
  }
  redirect(303, recovery ? '/auth/forgot-password?expired=1' : '/auth/sign-in?expired=1');
};

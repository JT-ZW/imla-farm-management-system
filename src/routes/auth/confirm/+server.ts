import { redirect } from '@sveltejs/kit';
import { farmDestination } from '#lib/server/auth.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, url }) => {
  const { supabase } = locals;
  const code = url.searchParams.get('code');
  const token_hash = url.searchParams.get('token_hash');
  const type = url.searchParams.get('type');
  const recoveryRequested = type === 'recovery' || url.searchParams.get('flow') === 'recovery';

  if (supabase && locals.authReady) {
    const otpType = type === 'email' || type === 'recovery' || type === 'invite' ? type : null;
    const otp = token_hash && otpType ? await supabase.auth.verifyOtp({ token_hash, type: otpType }) : null;
    const exchange = !otp && code ? await supabase.auth.exchangeCodeForSession(code) : null;
    const result = otp ?? exchange;
    const credentialSetup = otp
      ? otpType === 'recovery' || otpType === 'invite'
      : Boolean(exchange && 'redirectType' in exchange.data && exchange.data.redirectType === 'recovery');
    if (result && !result.error && result.data.session) {
      const accessToken = result.data.session.access_token;
      if (credentialSetup ? await locals.prepareCredential(accessToken) : await locals.startActivity(accessToken)) {
        if (credentialSetup) redirect(303, '/auth/reset-password');
        redirect(303, farmDestination(url.searchParams.get('next')));
      }
      await locals.endSession();
    }
  }
  redirect(303, recoveryRequested ? '/auth/forgot-password?expired=1' : '/auth/sign-in?expired=1');
};

import { error, redirect } from '@sveltejs/kit';
import { farmDestination } from '#lib/server/auth.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request, url }) => {
  if (request.headers.get('origin') !== url.origin) error(403, 'Invalid request origin.');
  const locked = url.searchParams.get('locked') === '1';
  const context = locked ? request.headers.get('x-imla-session') :
    request.headers.get('content-type') ? (await request.formData()).get('sessionContext') : null;
  if (context && context === locals.browserContext) await locals.endSession();
  redirect(303, locked ? '/auth/sign-in?' + new URLSearchParams({
    locked: '1', next: farmDestination(url.searchParams.get('next'))
  }) : '/auth/sign-in');
};

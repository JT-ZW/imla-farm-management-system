import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals }) => {
  const result = await locals.supabase?.auth.signOut({ scope: 'local' });
  if (result?.error) error(503, 'Could not sign out. Please try again.');
  redirect(303, '/auth/sign-in');
};

import { error, redirect } from '@sveltejs/kit';
import type { FarmSnapshot } from '$lib/farm';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url, getClientAddress }) => {
  const next = url.pathname + url.search;
  if (!locals.supabase && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(getClientAddress())) {
    return { accountId: 'local', local: true, snapshot: null, accountEmail: null };
  }
  const user = locals.supabase ? (await locals.supabase.auth.getUser()).data.user : null;
  if (!user) redirect(303, '/auth/sign-in?' + new URLSearchParams({ next }));
  if (!locals.supabase) error(503, 'The farm database is unavailable.');
  const { data, error: databaseError } = await locals.supabase.rpc('farmapp_load_workspace');
  if (databaseError) error(503, 'Imla could not load your farm records. Try again shortly.');
  return { accountId: user.id, local: false, snapshot: data as FarmSnapshot,
    accountEmail: url.pathname === '/settings' ? user.email ?? null : null };
};

import { error, redirect } from '@sveltejs/kit';
import type { FarmSnapshot } from '#lib/farm.ts';
import { products } from '#lib/farm.ts';
import { initialSalesQuery, salesSnapshot } from '#lib/sales-page.ts';
import type { SalesPage } from '#lib/sales-page.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url, getClientAddress }) => {
  const next = url.pathname + url.search;
  if (import.meta.env.DEV && !locals.supabase && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(getClientAddress())) {
    return { accountId: 'local', local: true, snapshot: null, salesPage: null, salesQuery: null, accountEmail: null, expiresAt: null, serverNow: Date.now(), sessionContext: null };
  }
  const session = await locals.activeSession();
  if (!session) redirect(303, '/auth/sign-in?' + new URLSearchParams({ next }));
  const { user, expiresAt } = session;
  if (!locals.supabase) error(503, 'The farm database is unavailable.');
  const [, family, item, tab] = url.pathname.split('/');
  const section = family === 'products' && products.some(product => product.id === item) ? tab : family;
  const salesQuery = section === 'sales' || section === 'credit-sales'
    ? initialSalesQuery(family === 'products' ? item : '', section === 'credit-sales') : null;
  const { data, error: databaseError } = salesQuery
    ? await locals.supabase.rpc('farmapp_load_sales', { options: salesQuery })
    : await locals.supabase.rpc('farmapp_load_workspace');
  if (databaseError) error(503, 'Imla could not load your farm records. Try again shortly.');
  const salesPage = salesQuery ? data as SalesPage : null;
  return { accountId: user.id, local: false, snapshot: salesPage ? salesSnapshot(salesPage) : data as FarmSnapshot, salesPage, salesQuery,
    accountEmail: url.pathname === '/settings' ? user.email ?? null : null, expiresAt,
    serverNow: Date.now(), sessionContext: session.context };
};

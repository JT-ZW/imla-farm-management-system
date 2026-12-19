import { json } from '@sveltejs/kit';
import { products } from '#lib/farm.ts';
import { isDate, recordsCsv } from '#lib/farm-files.ts';
import type { SalesPage } from '#lib/sales-page.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ message: 'Invalid request origin.' }, { status: 403 });
  const session = await locals.activeSession();
  if (!locals.supabase || !session || request.headers.get('x-imla-session') !== session.context) {
    return json({ message: 'Your session expired. Sign in again.' }, { status: 401 });
  }
  const query = await request.json().catch(() => null);
  if (!query || (query.product !== '' && !products.some(item => item.id === query.product)) ||
    !['all', 'cash', 'credit'].includes(query.payment) || (query.from !== '' && !isDate(query.from)) ||
    !isDate(query.to) || typeof query.search !== 'string' || query.search.length > 200 ||
    typeof query.batch !== 'string' || query.batch.length > 100 || typeof query.oldest !== 'boolean' ||
    !Number.isSafeInteger(query.page) || query.page < 0 || query.page > 2147483647) {
    return json({ message: 'Invalid sales filters.' }, { status: 400 });
  }
  const { data, error } = await locals.supabase.rpc('farmapp_load_sales', { options: query });
  if (error) return json({ message: 'Could not load sales. Try again.' }, { status: 503 });
  const page = data as SalesPage;
  return query.export === true
    ? new Response(recordsCsv(page.rows, page.batches, page.currency), { headers: { 'content-type': 'text/csv;charset=utf-8' } })
    : json(page);
};

import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ message: 'Invalid request origin.' }, { status: 403 });
  const session = await locals.activeSession();
  if (!session || request.headers.get('x-imla-session') !== session.context) return json({ message: 'Session expired.' }, { status: 401 });
  const expiresAt = await locals.extendActivity(session.id);
  return expiresAt ? json({ expiresAt }) : json({ message: 'Session expired.' }, { status: 401 });
};

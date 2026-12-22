import { json } from '@sveltejs/kit';
import { isEntry, validateFarm } from '#lib/farm-files.ts';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ locals, request, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ message: 'Invalid request origin.' }, { status: 403 });
  const { supabase } = locals;
  const session = await locals.activeSession();
  if (!supabase || !session || request.headers.get('x-imla-session') !== session.context) {
    return json({ message: 'Your session expired. Sign in again before saving.' }, { status: 401 });
  }
  let farm;
  let revision: number;
  try {
    const body = await request.json();
    if (!Number.isInteger(body?.revision) || body.revision < 0 || body.revision > 2147483646) throw new Error();
    revision = body.revision;
    farm = validateFarm(body.farm);
  } catch {
    return json({ message: 'The workspace contains invalid records, settings, or batch links.' }, { status: 400 });
  }
  const { data, error } = await supabase.rpc('farmapp_save_workspace', {
    expected_revision: revision, workspace_data: farm
  });
  if (error?.code === '42501') return json({ message: 'Your session expired. Sign in again before saving.' }, { status: 401 });
  if (error?.code === '40001') {
    return json({ message: 'This workspace changed in another tab or device. Refresh before saving again.' }, { status: 409 });
  }
  if (error) return json({ message: 'The database could not save your workspace. Try again.' }, { status: 503 });
  return json({ revision: data });
};

export const PATCH: RequestHandler = async ({ locals, request, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ message: 'Invalid request origin.' }, { status: 403 });
  const session = await locals.activeSession();
  if (!locals.supabase || !session || request.headers.get('x-imla-session') !== session.context) {
    return json({ message: 'Your session expired. Sign in again before saving.' }, { status: 401 });
  }
  const body = await request.json().catch(() => null);
  if (!body || !Number.isInteger(body.revision) || body.revision < 0 || body.revision > 2147483646 ||
    typeof body.creating !== 'boolean' ||
    !(body.removeId === undefined
      ? isEntry(body.entry)
      : !body.creating && body.entry === undefined && typeof body.removeId === 'string' && body.removeId.length > 0 && body.removeId.length <= 100)) {
    return json({ message: 'Invalid record details.' }, { status: 400 });
  }
  const { data, error } = await locals.supabase.rpc('farmapp_save_record', {
    expected_revision: body.revision, record_data: body.entry ?? null, remove_id: body.removeId ?? null, creating: body.creating
  });
  if (error?.code === '42501') return json({ message: 'Your session expired. Sign in again before saving.' }, { status: 401 });
  if (error?.code === '40001') return json({ message: 'This record changed in another tab or device. Refresh before saving again.' }, { status: 409 });
  if (error?.code === '23514' && body.entry?.dryingId) {
    return json({ message: 'Check the drying completion date and available dried stock for this sale.' }, { status: 400 });
  }
  if (error?.code === '23503' || error?.code === '23514') {
    return json({ message: 'This change conflicts with linked records or stock totals.' }, { status: 400 });
  }
  if (error) return json({ message: 'Could not save the record. Try again.' }, { status: 503 });
  return json({ revision: data });
};

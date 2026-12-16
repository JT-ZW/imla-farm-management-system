import { json } from '@sveltejs/kit';
import { validateFarm } from '$lib/farm-files';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ locals, request, url }) => {
  if (request.headers.get('origin') !== url.origin) return json({ message: 'Invalid request origin.' }, { status: 403 });
  const { supabase } = locals;
  if (!supabase || !(await supabase.auth.getUser()).data.user) {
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
  if (error?.code === '40001') {
    return json({ message: 'This workspace changed in another tab or device. Refresh before saving again.' }, { status: 409 });
  }
  if (error) return json({ message: 'The database could not save your workspace. Try again.' }, { status: 503 });
  return json({ revision: data });
};

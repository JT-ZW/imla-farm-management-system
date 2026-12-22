import { redirect } from '@sveltejs/kit';
import { farmDestination } from '#lib/server/auth.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
  redirect(303, '/auth/sign-in?' + new URLSearchParams({ next: farmDestination(url.searchParams.get('next')) }));
};

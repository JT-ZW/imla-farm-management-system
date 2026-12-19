import { defineEnvVars } from '@sveltejs/kit/env';

const optional = { schema: (value: string | undefined) => value };

export const variables = defineEnvVars({
  PUBLIC_SUPABASE_URL: optional,
  PUBLIC_SUPABASE_PUBLISHABLE_KEY: optional,
  SUPABASE_URL: optional,
  SUPABASE_PUBLISHABLE_KEY: optional,
  SUPABASE_ANON_KEY: optional,
  IMLA_SESSION_SECRET: optional
});

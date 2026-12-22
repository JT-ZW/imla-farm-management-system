import { PGlite } from '@electric-sql/pglite';
import { readdir, readFile } from 'node:fs/promises';

const directory = new URL('../supabase/migrations/', import.meta.url);
export const migrations = (await readdir(directory)).filter(name => name.endsWith('.sql')).sort();
export const markerFor = name => 'Fieldbook schema migration ' + name.slice(0, 12);

export async function isolatedDatabase() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    grant usage on schema auth to anon, authenticated;
    create table auth.users (id uuid primary key);
    create table auth.sessions (id uuid primary key, user_id uuid not null, created_at timestamptz not null default now());
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('imla_test.claims', true), '')::jsonb, '{}'::jsonb)
    $$;
    create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
  `);
  return db;
}

export async function applyMigrations(db, names = migrations) {
  for (const name of names) await db.exec(await readFile(new URL(name, directory), 'utf8'));
}

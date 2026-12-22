import { readFile } from 'node:fs/promises';
import { loadEnvFile } from 'node:process';
import pg from 'pg';

loadEnvFile(new URL('../.env', import.meta.url));
function configuredUrl(value, label) {
  try {
    return new URL(value);
  } catch {
    throw new Error(label + ' is missing or invalid.');
  }
}
const api = configuredUrl(process.env.PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL, 'Supabase project URL');
const connection = configuredUrl(process.env.SUPABASE_DB_URL, 'Supabase database URL');
const project = api.hostname.match(/^([a-z0-9]+)\.supabase\.co$/)?.[1];
const matchingHost = project && connection.hostname === 'db.' + project + '.supabase.co';
const matchingPooler = project && connection.hostname.endsWith('.pooler.supabase.com') &&
  decodeURIComponent(connection.username) === 'postgres.' + project;
if (api.protocol !== 'https:' || (!matchingHost && !matchingPooler) || !['postgres:', 'postgresql:'].includes(connection.protocol)) {
  throw new Error('The database URL could not be matched to the configured Supabase project.');
}
// Let the client verify the TLS certificate independently of URL parameters.
connection.search = '';
const certPath = process.env.SUPABASE_DB_CA_FILE;
const ssl = { rejectUnauthorized: true, ...(certPath ? { ca: await readFile(certPath, 'utf8') } : {}) };
export const db = new pg.Client({ connectionString: connection.href, ssl, connectionTimeoutMillis: 12000 });

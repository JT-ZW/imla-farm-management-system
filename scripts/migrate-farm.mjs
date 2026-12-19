import { readFile } from 'node:fs/promises';
import { loadEnvFile } from 'node:process';
import pg from 'pg';

const migrations = [
  '202612160001_farmapp.sql', '202612160002_farmapp_stock_use.sql',
  '202612160003_farmapp_sale_payment.sql', '202612160004_farmapp_credit_settlement.sql',
  '202612190005_farmapp_sales_performance.sql'
];
const marker = (name) => 'Fieldbook schema migration ' + name.slice(0, 12);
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
const db = new pg.Client({ connectionString: connection.href, ssl, connectionTimeoutMillis: 12000 });

let stage = 'connect';
try {
  await db.connect();
  await db.query('begin');
  await db.query("select pg_advisory_xact_lock(hashtext('fieldbook.farmapp.schema'))");
  stage = 'apply';
  const { rows: [existing] } = await db.query(`
    select to_regclass('public.farmapp_workspaces') as workspace,
      obj_description(to_regclass('public.farmapp_workspaces'), 'pg_class') as marker
  `);
  const current = migrations.findIndex((name) => marker(name) === existing.marker);
  if (existing.workspace && current < 0) {
    throw new Error('A table with this name is already in use.');
  }
  const pending = migrations.slice(current + 1);
  for (const name of pending) {
    await db.query(await readFile(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8'));
  }
  stage = 'verify';
  const { rows: [verified] } = await db.query(`
    select
      (select count(*)::int from pg_class where oid in
        (to_regclass('public.farmapp_workspaces'), to_regclass('public.farmapp_records')) and relrowsecurity) as protected_tables,
      has_function_privilege('authenticated', 'public.farmapp_save_workspace(integer,jsonb)', 'EXECUTE') as user_write,
      has_function_privilege('anon', 'public.farmapp_save_workspace(integer,jsonb)', 'EXECUTE') as guest_write,
      has_table_privilege('authenticated', 'public.farmapp_records', 'INSERT') as direct_write
  `);
  if (verified.protected_tables !== 2 || !verified.user_write || verified.guest_write || verified.direct_write) {
    throw new Error('Farm table security verification failed.');
  }
  await db.query("notify pgrst, 'reload schema'");
  await db.query('commit');
  console.log(pending.length ? 'Farm schema migrations applied and verified.' : 'Existing farm schema verified.');
} catch (error) {
  const known = ['ENETUNREACH', 'ETIMEDOUT', 'ENOTFOUND', 'ECONNREFUSED', 'EACCES',
    'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'DEPTH_ZERO_SELF_SIGNED_CERT', '28P01'];
  const code = typeof error.code === 'string' && (known.includes(error.code) || /^[0-9A-Z]{5}$/.test(error.code)) ? error.code : '';
  await db.query('rollback').catch(() => {});
  console.error('Farm database ' + stage + ' failed' + (code ? ' (' + code + ')' : '') + '.');
  process.exitCode = 1;
} finally {
  await db.end().catch(() => {});
}

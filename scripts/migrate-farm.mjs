import { readFile } from 'node:fs/promises';
import { db } from './production-farm-db.mjs';

const migrations = [
  '202612160001_farmapp.sql', '202612160002_farmapp_stock_use.sql',
  '202612160003_farmapp_sale_payment.sql', '202612160004_farmapp_credit_settlement.sql',
  '202612190005_farmapp_sales_performance.sql', '202612220006_farmapp_mushroom_inventory.sql',
  '202612220007_farmapp_expense_categories.sql', '202612220008_farmapp_staff_security.sql',
  '202612220009_farmapp_record_changes.sql', '202612220010_farmapp_email_sign_in.sql'
];
const marker = (name) => 'Fieldbook schema migration ' + name.slice(0, 12);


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
        (to_regclass('public.farmapp_workspaces'), to_regclass('public.farmapp_records'),
        to_regclass('farmapp_private.staff'), to_regclass('farmapp_private.staff_sessions'),
        to_regclass('farmapp_private.audit_events')) and relrowsecurity) as protected_tables,
      has_function_privilege('authenticated', 'public.farmapp_save_workspace(integer,jsonb)', 'EXECUTE') as user_write,
      has_function_privilege('anon', 'public.farmapp_save_workspace(integer,jsonb)', 'EXECUTE') as guest_write,
      has_table_privilege('authenticated', 'public.farmapp_records', 'INSERT') as direct_write,
      has_schema_privilege('authenticated', 'farmapp_private', 'USAGE') as staff_private_schema,
      has_function_privilege('anon', 'public.farmapp_save_record(integer,jsonb,text,boolean)', 'EXECUTE') as guest_record_write,
      has_function_privilege('authenticated', 'public.farmapp_save_record(integer,jsonb,text,boolean)', 'EXECUTE') as staff_record_write
  `);
  if (verified.protected_tables !== 5 || !verified.user_write || verified.guest_write || verified.direct_write ||
    verified.staff_private_schema || verified.guest_record_write || !verified.staff_record_write) {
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

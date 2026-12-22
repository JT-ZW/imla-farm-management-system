import { createHash } from 'node:crypto';
import { db as source } from './production-farm-db.mjs';
import { applyMigrations, isolatedDatabase, markerFor, migrations } from './isolated-farm-db.mjs';

const tables = [
  { name: 'public.farmapp_workspaces', order: 'owner_id' },
  { name: 'public.farmapp_records', order: 'owner_id, id' },
  { name: 'farmapp_private.staff', order: 'user_id' },
  { name: 'farmapp_private.audit_events', order: 'id' }
];

const fingerprint = json => createHash('sha256').update(json).digest('hex');

async function capture(database, { name, order }) {
  const { rows: [row] } = await database.query(`
    select coalesce(jsonb_agg(to_jsonb(item) order by ${order}), '[]'::jsonb)::text as data,
      count(*)::integer as count
    from ${name} item
  `);
  return row;
}

let target;
let stage = 'connect to production';
try {
  await source.connect();
  await source.query('begin isolation level repeatable read read only');
  await source.query("set local timezone to 'UTC'");
  await source.query("set local statement_timeout to '30s'");
  stage = 'capture read-only production backup';
  const { rows: [{ marker, has_staff: hasStaff }] } = await source.query(`
    select obj_description(to_regclass('public.farmapp_workspaces'), 'pg_class') as marker,
      to_regclass('farmapp_private.staff') is not null as has_staff
  `);
  const version = migrations.findIndex(name => markerFor(name) === marker);
  if (version < 0) throw new Error('Unknown production migration marker.');
  const included = hasStaff ? tables : tables.slice(0, 2);
  const snapshots = [];
  for (const table of included) snapshots.push([table, await capture(source, table)]);
  const identities = new Set(JSON.parse(snapshots[0][1].data).map(workspace => workspace.owner_id));
  if (hasStaff) for (const staff of JSON.parse(snapshots[2][1].data)) identities.add(staff.user_id);
  await source.query('commit');

  stage = 'restore into a disposable database';
  target = await isolatedDatabase();
  await applyMigrations(target, migrations.slice(0, version + 1));
  await target.query('insert into auth.users (id) select unnest($1::uuid[])', [[...identities]]);
  await target.exec('begin');
  if (hasStaff) await target.exec(`
    alter table public.farmapp_workspaces disable trigger user;
    alter table public.farmapp_records disable trigger user;
  `);
  for (const [{ name }, { data }] of snapshots) {
    const identity = name === 'farmapp_private.audit_events' ? 'overriding system value' : '';
    await target.query(`insert into ${name} ${identity}
      select * from jsonb_populate_recordset(null::${name}, $1::jsonb)`, [data]);
  }
  if (hasStaff) await target.exec(`
    alter table public.farmapp_workspaces enable trigger user;
    alter table public.farmapp_records enable trigger user;
    select setval(pg_get_serial_sequence('farmapp_private.audit_events','id'),
      coalesce((select max(id) from farmapp_private.audit_events), 1),
      exists(select 1 from farmapp_private.audit_events));
  `);
  await target.exec('commit');

  stage = 'verify restored rows and apply pending migrations';
  for (const [table, backup] of snapshots) {
    const restored = await capture(target, table);
    if (restored.count !== backup.count || fingerprint(restored.data) !== fingerprint(backup.data)) {
      throw new Error('Read-back verification failed.');
    }
  }
  await applyMigrations(target, migrations.slice(version + 1));
  const restored = await capture(target, tables[1]);
  if (restored.count !== snapshots[1][1].count) throw new Error('Record count changed on upgrade.');
  console.log('Production farm recovery verified in a disposable database.');
  console.log('Source migration: ' + migrations[version].slice(0, 12) +
    '. Restored workspaces: ' + snapshots[0][1].count + '. Restored records: ' + restored.count + '.');
  console.log('Pending migrations rehearsed: ' + (migrations.length - version - 1) + '.');
} catch (error) {
  const code = typeof error.code === 'string' && /^[A-Z0-9_]{3,35}$/.test(error.code) ? ' (' + error.code + ')' : '';
  console.error('Recovery rehearsal failed during ' + stage + code + '.');
  process.exitCode = 1;
} finally {
  await target?.close();
  await source.end().catch(() => {});
}

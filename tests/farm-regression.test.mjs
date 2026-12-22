import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { applyMigrations, isolatedDatabase, migrations } from '../scripts/isolated-farm-db.mjs';

registerHooks({
  resolve(specifier, context, next) {
    return next(specifier === './farm' ? './farm.ts' : specifier, context);
  }
});

const { amount, amountCents, mushroomStock } = await import('../src/lib/farm.ts');
const { makeBackup, readBackup, inventoryError } = await import('../src/lib/farm-files.ts');
const { issueIdleCookie, readIdleCookie, sessionContext } = await import('../src/lib/server/idle-session.ts');
const { IDLE_TIMEOUT_MS } = await import('../src/lib/session.ts');

const date = '2026-12-22';
const record = (id, kind, quantity, extra = {}) => ({
  id, kind, quantity, date, label: id, product: 'mushrooms', rate: 0, grams: 0, batch: '', notes: '', ...extra
});
const batch = record('batch', 'batch', 0);
const harvest = record('harvest', 'production', 10, { batch: batch.id });
const offcuts = record('cuts', 'offcuts', 2, { batch: batch.id, routedKg: 1, driedKg: 0.1, driedOn: date });
const drying = record('drying', 'drying', 3, { batch: batch.id, driedKg: 0.3, driedOn: date });
const expense = record('expense', 'expense', 0.125, { rate: 8.04, expenseCategory: 'capital' });
const fresh = record('fresh', 'sale', 30, { unit: 'punnet', grams: 200, rate: 3 });
const dried = record('dried', 'sale', 1, { unit: 'lot', grams: 100, rate: 20, paymentType: 'credit', dryingId: drying.id });
const farm = entries => ({ entries, defaults: {}, currency: 'USD' });

test('money, inventory, backup and the separate credential cookie', () => {
  const entries = [batch, harvest, offcuts, drying, expense, fresh, dried];
  assert.equal(amountCents(expense), 101);
  assert.equal(amount({ quantity: 1.255, rate: 1 }), 1.26);
  assert.equal(amount({ quantity: 1.25e-3, rate: 804 }), 1.01);
  assert.deepEqual(readBackup(makeBackup(farm(entries))), farm(entries));
  assert.equal(mushroomStock(entries).available, -1);
  assert.equal(mushroomStock(entries).driedAvailable, 0.3);
  assert.equal(inventoryError(entries), '');
  assert.match(inventoryError([...entries, { ...dried, id: 'extra', grams: 300 }]), /dried weight/);
  const now = Date.now();
  const id = '00000000-0000-4000-8000-000000000001';
  const secret = 'isolated-test-secret';
  const idle = issueIdleCookie(id, secret, now);
  assert.equal(readIdleCookie(idle.value, secret, now + IDLE_TIMEOUT_MS), null);
  assert.equal(readIdleCookie(idle.value, sessionContext('credential-setup', secret), now), null);
});

test('staff permissions, expiry, audit, record concurrency and recovery', { timeout: 30000 }, async () => {
  const db = await isolatedDatabase();
  const owner = '10000000-0000-4000-8000-000000000001';
  const other = '10000000-0000-4000-8000-000000000002';
  const guest = '10000000-0000-4000-8000-000000000003';
  const first = '20000000-0000-4000-8000-000000000001';
  const second = '20000000-0000-4000-8000-000000000002';
  const third = '20000000-0000-4000-8000-000000000003';

  const query = (sql, params) => db.query(sql, params);
  const select = async (sql, params) => (await query(sql, params)).rows[0]?.value;
  const identity = async (user, session, aal = 'aal1') => {
    await db.exec('set role authenticated');
    await query("select set_config('imla_test.claims', $1, false)", [JSON.stringify({ sub: user, session_id: session, aal })]);
  };
  const touch = start => select('select public.farmapp_touch_session($1) as value', [start]);
  const revision = () => select("select (farmapp_load_workspace()->>'revision')::integer as value");
  const saveAll = (version, entries) => select('select farmapp_save_workspace($1, $2) as value', [version, JSON.stringify(farm(entries))]);
  const save = (version, entry, creating = true) => select(
    'select farmapp_save_record($1, $2, null, $3) as value', [version, JSON.stringify(entry), creating]
  );
  try {
    await applyMigrations(db, migrations.slice(0, 7));
    for (const [user, session] of [[owner, first], [other, second], [guest, third]]) {
      await query('insert into auth.users values ($1)', [user]);
      await query('insert into auth.sessions (id,user_id) values ($1,$2)', [session, user]);
    }
    await identity(owner, first);
    await saveAll(0, [batch, harvest, offcuts, drying, expense]);
    await db.exec('reset role');
    await applyMigrations(db, migrations.slice(7));
    await query('insert into farmapp_private.staff (user_id) values ($1)', [other]);

    await db.exec('set role anon');
    await assert.rejects(touch(true), { code: '42501' });
    await db.exec('reset role');
    await identity(guest, third);
    assert.equal(await touch(true), null);
    await assert.rejects(save(0, expense), { code: '42501' });
    await db.exec('reset role');
    await identity(owner, first, 'aal1');
    assert.equal(await select('select public.farmapp_staff_access() as value'), true);
    await assert.rejects(save(1, fresh), { code: '42501' });
    assert.equal(await touch(false), null);
    const expires = Number(await touch(true));
    assert.ok(expires - Date.now() > 595000 && expires - Date.now() <= 600000);
    const original = await revision();
    assert.equal(original, 1);
    const savedFresh = await save(original, fresh);
    const savedDry = await save(original, dried);
    assert.equal(savedDry, savedFresh + 1);
    await assert.rejects(save(original, { ...dried, label: 'stale edit' }, false), { code: '40001' });
    await assert.rejects(save(savedDry, { ...dried, id: 'oversold', grams: 300 }), { code: '23514' });
    assert.equal(await revision(), savedDry);
    const settled = { ...dried, paymentType: 'cash', paidOn: date };
    await save(savedDry, settled, false);
    await assert.rejects(query('delete from public.farmapp_records'), { code: '42501' });
    await assert.rejects(query('select * from farmapp_private.audit_events'), { code: '42501' });

    await db.exec('reset role');
    assert.equal(await select("select count(*)::integer as value from farmapp_private.audit_events where record_id='dried'"), 2);
    assert.equal(await select("select current->>'payment_type' as value from farmapp_private.audit_events where record_id='dried' and operation='UPDATE'"), 'cash');
    await identity(other, second);
    assert.ok(await touch(true));
    assert.deepEqual((await query('select id from public.farmapp_records')).rows, []);
    await assert.rejects(save(0, { ...expense, rate: 99 }, false), { code: '40001' });
    await db.exec('reset role');
    await query("update farmapp_private.staff_sessions set expires_at=clock_timestamp()-interval '1 second' where session_id=$1", [first]);
    await identity(owner, first);
    assert.equal(await touch(false), null);
    assert.equal(await touch(true), null);
    assert.deepEqual((await query('select id from public.farmapp_records')).rows, []);
    await assert.rejects(saveAll(3, []), { code: '42501' });

    await db.exec('reset role');
    const newSession = '20000000-0000-4000-8000-000000000004';
    await query('insert into auth.sessions (id,user_id) values ($1,$2)', [newSession, owner]);
    await identity(owner, newSession);
    assert.ok(await touch(true));
    const categoryRevision = await revision();
    await save(categoryRevision, { ...expense, expenseCategory: 'operational' }, false);
    const snapshot = await select('select farmapp_load_workspace() as value');
    assert.equal(snapshot.farm.entries.find(entry => entry.id === expense.id)?.expenseCategory, 'operational');
    await saveAll(snapshot.revision, snapshot.farm.entries.filter(entry => entry.id !== fresh.id));
    await saveAll(snapshot.revision + 1, readBackup(makeBackup(snapshot.farm)).entries);
    const recovered = await select('select farmapp_load_workspace() as value');
    assert.deepEqual(recovered.farm, snapshot.farm);
    await query('select farmapp_end_session()');
    assert.equal(await touch(true), null);
    assert.deepEqual((await query('select id from public.farmapp_records')).rows, []);
  } finally {
    await db.close();
  }
});

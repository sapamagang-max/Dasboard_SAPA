import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { prepareExport } from '../src/domain/export.ts';

const migrationDir = new URL('../supabase/migrations/', import.meta.url);
const schema = readdirSync(migrationDir)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => readFileSync(new URL(f, migrationDir), 'utf8'))
  .join('\n');
const ids = [
  '00000000-0000-4000-a000-000000000001',
  '00000000-0000-4000-a000-000000000002',
  '00000000-0000-4000-a000-000000000003',
  '00000000-0000-4000-a000-000000000004',
];
const header =
  'shipment_id,store_code,store_name,branch,regional,status,sla_category,ship_date,customer_name';
test('CSV menjaga ID dan menghapus PII, konflik diblokir', () => {
  const row =
    '00001,T01,Toko Uji,B,R,Packing,4. > 1 Jam,"Dec 1, 2026",TEST-PRIVATE';
  const p = prepareExport([header, row, row].join('\n'));
  assert.equal(p.rows[0].id, '00001');
  assert.equal(p.duplicates, 1);
  assert.ok(!JSON.stringify(p).includes('TEST-PRIVATE'));
  assert.throws(
    () =>
      prepareExport([header, row, row.replace('Packing', 'New')].join('\n')),
    /konflik/,
  );
});

test('isolasi PostgreSQL, import atomik, retry dan revisi laporan', async () => {
  const db = new PGlite();
  try {
    await db.exec(
      `create role authenticated; create role anon; create role service_role; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;`,
    );
    await db.exec(schema);
    for (const [i, id] of ids.entries()) {
      await db.query('insert into auth.users values($1)', [id]);
      if (i < 3)
        await db.query('insert into sapa_ops.assignment values($1,$2,$3)', [
          id,
          i === 0 ? 'importer' : 'store',
          ['R', 'A', 'B'][i],
        ]);
    }
    await db.exec('set role anon');
    const configure = (version: number, labels: string[]) =>
      db.query('select public.sapa_manage_delay_reasons($1,$2)', [version, labels]);
    await assert.rejects(configure(1, ['A','a']), /Invalid reason list/);
    await configure(1, ['Kurir penuh','Lainnya']);
    await assert.rejects(configure(1, ['Terlambat']), /Reload settings/);
    await db.exec('reset role');
    await db.exec("update sapa_ops.policy set cutoff='23:59:59';set role anon");
    await assert.rejects(db.query('select * from sapa_ops.delay_reason_config'), /permission denied/);
    const publicRow = {
      id: 'test-public',
      store: 'PUB',
      name: 'Toko Uji',
      branch: 'B',
      region: 'Public test',
      status: 'Packing',
      sla: 4,
      day: '2026-11-30',
    };
    await db.exec('begin');
    await db.query('select public.sapa_open_import(now(),true,$1)', [
      JSON.stringify([publicRow]),
    ]);
    assert.equal(
      (await db.query("select store from public.sapa_open_stores('PUB')")).rows
        .length,
      1,
    );
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select jsonb_array_length(public.sapa_open_snapshot()->'rows') as n",
        )
      ).rows[0].n,
      1,
    );
    await db.query(
      "select public.sapa_open_save_condition('PUB',0,'Petugas Uji',1,'Baik',null,'',false)",
    );
    await db.query(`select public.sapa_open_report('PUB',jsonb_build_array(jsonb_build_object('id',t->'id','version',0)),
      '{"position":"Packing","category":"Kurir penuh","reason":"","note":""}'::jsonb,gen_random_uuid(),'')
      from jsonb_array_elements(public.sapa_open_tasks((now() at time zone 'Asia/Jakarta')::date,'PUB')) t`);
    assert.equal(
      (
        await db.query<{ v: string }>(
          "select public.sapa_open_tasks((now() at time zone 'Asia/Jakarta')::date,'PUB')->0->>'version' as v",
        )
      ).rows[0].v,
      '1',
    );
    await db.exec('reset role;set role authenticated');
    await configure(2, ['Operasional toko']);
    await db.exec('reset role;set role anon');
    const revise = (category: string) => db.query(`select public.sapa_open_report('PUB',
      jsonb_build_array(jsonb_build_object('id',t->'id','version',1)),
      jsonb_build_object('position','Packing','category',$1::text,'reason','','note',''),gen_random_uuid(),'Koreksi uji')
      from jsonb_array_elements(public.sapa_open_tasks((now() at time zone 'Asia/Jakarta')::date,'PUB')) t`,[category]);
    await db.exec('savepoint invalid_reason');
    await assert.rejects(db.query(`select public.sapa_open_report('PUB',jsonb_build_array(jsonb_build_object('id',t->'id','version',1)),
        '{"position":"Packing","category":"Tidak terdaftar","reason":"","note":""}',gen_random_uuid(),'Koreksi')
        from jsonb_array_elements(public.sapa_open_tasks((now() at time zone 'Asia/Jakarta')::date,'PUB')) t`), /Inactive delay reason/);
    await db.exec('rollback to invalid_reason');
    await revise('Kurir penuh');
    await db.exec('rollback');
    await assert.rejects(db.query('select public.sapa_session()'));
    await db.exec('reset role;set role authenticated');
    const login = (i: number) =>
      db.query("select set_config('request.jwt.claim.sub',$1,false)", [ids[i]]);
    const read = async () =>
      (
        await db.query<{
          v: { id: number; version: number; payload: unknown; store: string }[];
        }>(
          "select public.sapa_tasks((now() at time zone 'Asia/Jakarta')::date) v",
        )
      ).rows[0].v;
    await login(0);
    const now = Date.now();
    const capture = (offset: number) => new Date(now + offset).toISOString();
    const sample = ['A', 'B'].map((store, i) => ({
      id: '00' + i,
      store,
      name: 'Toko uji',
      branch: store === 'A' ? 'CA' : 'CB',
      region: 'R',
      status: 'Packing',
      sla: 4,
      day: '2026-11-30',
    }));
    const upload = (data: unknown, offset: number) =>
      db.query('select public.sapa_import($1,true,$2)', [
        capture(offset),
        JSON.stringify(data),
      ]);
    await upload(sample, 0);
    await upload(sample, 0);
    const snapshot = async () =>
      (
        await db.query<{ v: { rows: unknown[]; latest: unknown } }>(
          'select public.sapa_snapshot() v',
        )
      ).rows[0].v;
    assert.equal((await snapshot()).rows.length, 2);
    await assert.rejects(upload(sample.slice(1), 0));
    await assert.rejects(upload(sample, -1000));
    await assert.rejects(upload([{ ...sample[0], region: 'Outside' }], 1000));
    await assert.rejects(
      upload([{ ...sample[0], customer_name: 'private' }], 1000),
    );
    assert.equal((await read()).length, 2);
    await login(3);
    assert.deepEqual(await read(), []);
    assert.deepEqual((await snapshot()).rows, []);
    await login(1);
    assert.deepEqual((await snapshot()).rows, []);
    const scoped = await read();
    assert.equal(scoped.length, 1);
    assert.equal(scoped[0].store, 'A');
    await assert.rejects(upload(sample, 2000));
    await assert.rejects(db.query('select * from sapa_ops.shipment'));
    const condition = () =>
      db.query(
        "select public.sapa_save_condition(0,'Petugas Uji',2,'Baik',null,'',false)",
      );
    await condition();
    await assert.rejects(condition());
    const report = (rows: unknown, key: string, reason = '') =>
      db.query('select public.sapa_report($1,$2,$3,$4)', [
        JSON.stringify(rows),
        JSON.stringify({
          position: 'Packing',
          category: 'Operasional toko',
          reason: '',
          note: '',
        }),
        key,
        reason,
      ]);
    const target = { id: scoped[0].id, version: 0 };
    await assert.rejects(report([target, { id: 999, version: 0 }], ids[3]));
    assert.equal((await read())[0].version, null);
    await report([target], ids[3]);
    await report([target], ids[3]);
    assert.equal((await read())[0].version, 1);
    await assert.rejects(report([target], ids[1], 'koreksi'));
    await report([{ ...target, version: 1 }], ids[1], 'koreksi');
    await login(0);
    await upload(sample.slice(1), 1000);
    assert.equal((await read()).find((r) => r.store === 'A')?.version, 2);
    await login(2);
    assert.equal((await read())[0].store, 'B');
    await db.exec(
      "reset role; update sapa_ops.policy set cutoff='00:00';set role authenticated",
    );
    await login(0);
    await upload([{ ...sample[1], id: 'after-cutoff' }], 2000);
    assert.equal((await snapshot()).rows.length, 3);
    assert.equal((await read()).length, 2);
    await db.exec('reset role');
    await db.query("insert into sapa_ops.assignment values($1,'dss','R')", [
      ids[3],
    ]);
    await db.query("insert into sapa_ops.dss_coverage values($1,'R','CA')", [
      ids[3],
    ]);
    await db.exec('set role authenticated');
    await login(3);
    assert.equal((await snapshot()).rows.length, 1);
    assert.equal((await snapshot()).latest, null);
    assert.deepEqual(
      (await read()).map((row) => row.store),
      ['A'],
    );
    await assert.rejects(upload(sample, 3000));
    await db.exec('reset role');
    await db.query('delete from sapa_ops.dss_coverage where user_id=$1', [
      ids[3],
    ]);
    await db.exec('set role authenticated');
    assert.deepEqual(await read(), []);
    assert.deepEqual((await snapshot()).rows, []);
  } finally {
    await db.close();
  }
});

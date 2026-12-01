import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applySnapshot, initialCapture, initialRows, previewCsv } from '../src/domain/monitor.ts';

const sample = readFileSync(new URL('../public/demo/snapshot-11.csv', import.meta.url), 'utf8');
const newTime = '2026-12-01T11:00';

test('snapshot lengkap 5 → 7 mempertahankan tugas dan status laporan', () => {
  const result = applySnapshot(initialRows, previewCsv(sample), newTime, initialCapture, true);
  assert.equal(result.rows.length, 7);
  assert.equal(result.added, 2);
  assert.equal(result.rows.filter(row => !row.visible).length, 2);
  assert.equal(result.rows.find(row => row.id === 'SHP-DEMO-003')?.status, 'reported');
  assert.equal(initialRows.every(row => row.visible), true);
});

test('snapshot parsial tidak menyimpulkan pesanan hilang dan capture lama ditolak', () => {
  const preview = previewCsv(sample);
  const result = applySnapshot(initialRows, preview, newTime, initialCapture, false);
  assert.ok(result.rows.every(row => row.visible));
  assert.throws(() => applySnapshot(result.rows, preview, newTime, newTime, false), /lebih baru/);
});

test('BOM dan kutip didukung, duplikat identik dihitung, konflik diblokir', () => {
  const preview = previewCsv('\ufeff' + sample + '"SHP-DEMO-001","T-DEMO-01",">12 jam"\r\nSHP-DEMO-001,T-DEMO-01,>1 jam');
  assert.equal(preview.duplicates, 1);
  assert.equal(preview.errors.length, 1);
  assert.throws(() => applySnapshot(initialRows, preview, newTime, initialCapture, true), /Perbaiki/);
});

test('header yang tidak didukung dan kode di luar fixture ditolak', () => {
  assert.throws(() => previewCsv('Store,Store Name\nAA01,Nama'), /header/);
  assert.equal(previewCsv('shipment_id,store_code,sla\n001,AA01,>1 jam').errors.length, 1);
  assert.throws(() => previewCsv('shipment_id,store_code,sla\n"belum selesai'), /belum ditutup/);
});

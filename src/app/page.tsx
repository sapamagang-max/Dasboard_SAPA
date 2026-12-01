'use client';
import Link from 'next/link';
import { Source } from './source';
import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AccessGate, useTasks, type Access } from '../lib/access';
import { prepareExport } from '../domain/export';

function Monitoring({ db, access }: { db: SupabaseClient; access: Access }) {
  const [revision, setRevision] = useState(0);
  const [date, setDate] = useState(access.today);
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState<ReturnType<typeof prepareExport>>();
  const [capture, setCapture] = useState('');
  const [complete, setComplete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const tasks = useTasks(db, date, query);
  return (
    <>
      {access.role === 'importer' && (
        <section className="panel upload">
          <div className="panel-head">
            <h2>Impor export perusahaan</h2>
          </div>
          <div className="upload-fields">
            <label>
              File CSV
              <input
                type="file"
                accept=".csv"
                disabled={busy}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  setPreview(undefined);
                  setMsg('');
                  if (!file) return;
                  setBusy(true);
                  try {
                    if (!/\.csv$/i.test(file.name) || file.size > 10485760)
                      throw Error('Pilih CSV maksimal 10 MB.');
                    const p = prepareExport(
                      new TextDecoder('utf-8', { fatal: true }).decode(
                        await file.arrayBuffer(),
                      ),
                    );
                    if (p.region !== access.scope)
                      throw Error('Region di luar penugasan.');
                    setPreview(p);
                  } catch (err) {
                    setMsg(
                      err instanceof Error
                        ? err.message
                        : 'File tidak dapat dibaca.',
                    );
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </label>
            <label>
              Waktu capture WIB
              <input
                type="datetime-local"
                value={capture}
                disabled={busy}
                onChange={(e) => setCapture(e.target.value)}
              />
            </label>
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={complete}
              disabled={busy}
              onChange={(e) => setComplete(e.target.checked)}
            />
            Snapshot lengkap untuk seluruh region
          </label>
          {preview && (
            <div className="preview">
              <p>
                {preview.rows.length} shipment unik · {preview.duplicates}{' '}
                duplikat identik · {preview.region}
              </p>
              <button
                className="primary"
                disabled={busy || !capture}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const { error, data } = await db.rpc('sapa_import', {
                      p_capture: capture + ':00+07:00',
                      p_complete: complete,
                      p_rows: preview.rows,
                    });
                    if (error) {
                      setMsg(
                        'Impor ditolak. Periksa scope, waktu capture, dan konflik shipment.',
                      );
                      return;
                    }
                    setRevision((n) => n + 1);
                    setMsg(data + ' shipment tersimpan.');
                    setPreview(undefined);
                    setDate(capture.slice(0, 10));
                    tasks.setAfter(0);
                    tasks.refresh();
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Konfirmasi impor
              </button>
            </div>
          )}
          <p role="status">{msg}</p>
        </section>
      )}
      <Source db={db} refresh={revision} />
      <section className="panel">
        <div className="panel-head">
          <h2>Tugas pelaporan</h2>
          <button onClick={tasks.refresh}>Perbarui</button>
        </div>
        <div className="filters">
          <label>
            Cari shipment atau toko
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                tasks.setAfter(0);
              }}
            />
          </label>
          <label>
            Tanggal monitoring
            <input
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                tasks.setAfter(0);
              }}
            />
          </label>
        </div>
        {tasks.error ? (
          <p role="alert">Data gagal dimuat.</p>
        ) : tasks.loading ? (
          <p>Memuat tugas…</p>
        ) : !tasks.rows.length ? (
          <p className="empty">Belum ada tugas yang sesuai.</p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Shipment</th>
                  <th>Toko</th>
                  <th>Status sumber</th>
                  <th>Laporan toko</th>
                  <th>Visibilitas</th>
                </tr>
              </thead>
              <tbody>
                {tasks.rows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.shipment}</td>
                    <td>
                      {row.name} · {row.store}
                    </td>
                    <td>{row.status}</td>
                    <td>{row.payload?.position ?? 'Belum lapor'}</td>
                    <td>
                      {row.visible
                        ? 'Terlihat'
                        : 'Terakhir terlihat pada snapshot sebelumnya'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="pager">
          <button disabled={!tasks.after} onClick={() => tasks.setAfter(0)}>
            Halaman pertama
          </button>
          <button
            disabled={!tasks.more}
            onClick={() => tasks.setAfter(tasks.rows.at(-1)!.id)}
          >
            Berikutnya
          </button>
        </div>
      </section>
    </>
  );
}
export default function Page() {
  return (
    <main className="content">
      <div className="intro">
        <div>
          <p className="eyebrow">DIGITAL STORE SUPPORT</p>
          <h1>Monitoring toko</h1>
        </div>
      </div>
      <AccessGate
        store={false}
        publicEntry={
          <section className="panel entry-panel">
            <h2>Ruang kerja petugas</h2>
            <p>Verifikasi penugasan untuk melihat monitoring atau mengimpor data.</p>
            <Link className="primary entry-link" href="/akses">
              Buka ruang kerja petugas
            </Link>
          </section>
        }
      >
        {(db, access) => (
          <Monitoring key={access.scope} db={db} access={access} />
        )}
      </AccessGate>
    </main>
  );
}

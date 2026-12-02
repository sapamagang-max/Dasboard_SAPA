'use client';
import Image from 'next/image';
import Link from 'next/link';
import { Source } from './source';
import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { PublicPortal, useTasks, type Access } from '../lib/access';
import { prepareExport } from '../domain/export';

function Monitoring({ db, access }: { db: SupabaseClient; access: Access }) {
  const [menu, setMenu] = useState('Pesanan');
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
      <nav className="menu" aria-label="Menu dashboard">
        {['Pesanan', 'Tugas', ...(access.role === 'importer' ? ['Impor CSV'] : [])].map(item =>
          <button key={item} aria-current={menu === item ? 'page' : undefined} onClick={() => setMenu(item)}>{item}</button>
        )}
        <Link href="/pengaturan">Alasan</Link>
      </nav>
      {menu === 'Pesanan' && <Source db={db} refresh={revision} />}
      {menu === 'Impor CSV' && access.role === 'importer' && (
        <section className="panel upload">
          <div className="panel-head">
            <h2>Impor CSV perusahaan</h2>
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
              Waktu pengambilan data (WIB)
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
                    const { error, data } = await db.rpc('sapa_open_import', {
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
      {menu === 'Tugas' && <section className="panel">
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
                    <td>{row.payload?.category ?? 'Belum lapor'}{row.payload && <small>{row.payload.position}</small>}</td>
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
      </section>}
    </>
  );
}
export default function Page() {
  return (
    <>
      <header className="mast"><div className="mast-inner"><div className="wordmark">SAPA<span>Dashboard</span></div><Image src="/brand/alfamart.png" alt="Alfamart" width={95} height={36} priority style={{width: 95, height: 'auto'}} /></div></header>
      <main className="content">
      <div className="intro">
        <div>
          <p className="eyebrow">DIGITAL STORE SUPPORT</p>
          <h1>Monitoring pesanan</h1>
        </div>
      </div>
      <PublicPortal store={false}>
        {(db, access) => (
          <Monitoring key={access.scope} db={db} access={access} />
        )}
      </PublicPortal>
    </main></>
  );
}

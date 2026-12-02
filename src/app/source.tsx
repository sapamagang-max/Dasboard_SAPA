import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Row = {
  id: string;
  store: string;
  name: string;
  branch: string;
  status: string;
  sla: number;
  visible: boolean;
};
type Page = {
  latest: {
    capture: string;
    published: string;
    records: number;
    complete: boolean;
  } | null;
  rows: Row[];
};
const slaLabels = [
  '',
  '<30 menit',
  '>30 menit',
  '>45 menit',
  '>1 jam',
  '>2 jam',
  '>6 jam',
  '>12 jam',
];
const time = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
});
export function Source({
  db,
  refresh,
}: {
  db: SupabaseClient;
  refresh: number;
}) {
  const [query, setQuery] = useState('');
  const [after, setAfter] = useState('');
  const [page, setPage] = useState<Page>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    const load = () =>
      db
        .rpc('sapa_open_snapshot', { p_after: after, p_query: query.trim() })
        .then(({ data, error }) => {
          if (active) {
            setPage(error ? undefined : data);
            setError(!!error);
          }
        });
    const timer = setTimeout(() => void load(), 180);
    const poll = setInterval(() => {
      if (!document.hidden) void load();
    }, 30000);
    return () => {
      active = false;
      clearTimeout(timer);
      clearInterval(poll);
    };
  }, [db, query, after, refresh]);
  function changePage(id: string) {
    setPage(undefined);
    setAfter(id);
  }
  return (
    <>
      {page?.latest && <aside className="summary" aria-label="Ringkasan impor terakhir">
        <div><span>Pesanan dalam impor terakhir</span><strong>{page.latest.records.toLocaleString('id-ID')}</strong></div>
        <div><span>Data per</span><b>{time.format(new Date(page.latest.capture))} WIB</b><small>{page.latest.complete ? 'Ekspor lengkap' : 'Ekspor sebagian'}</small></div>
      </aside>}
      <section className="panel orders">
      <div className="panel-head"><h2>Daftar pesanan</h2></div>
      <div className="filters">
        <label>
          Cari toko atau ID pesanan
          <input
            type="search" placeholder="Kode toko, nama toko, atau ID pesanan"
            value={query}
            onChange={(e) => {
              changePage('');
              setQuery(e.target.value);
            }}
          />
        </label>
      </div>
      {error ? (
        <p role="alert">Daftar pesanan gagal dimuat.</p>
      ) : !page ? (
        <p>Memuat pesanan…</p>
      ) : !page.rows.length ? (
        <p className="empty">Tidak ada pesanan yang sesuai.</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>ID pesanan</th>
                <th>Toko</th>
                <th>Cabang</th>
                <th>Status sumber</th>
                <th>SLA</th>
                <th>Dalam ekspor</th>
              </tr>
            </thead>
            <tbody>
              {page.rows.slice(0, 50).map((row) => (
                <tr key={row.id}>
                  <td className="order-id">{row.id}</td>
                  <td>
                    <strong>{row.name}</strong><small>{row.store}</small>
                  </td>
                  <td data-label="Cabang">{row.branch}</td>
                  <td className="order-state"><span>{row.status}</span></td>
                  <td data-label="SLA">{slaLabels[row.sla] || '—'}</td>
                  <td data-label="Dalam ekspor">
                    {row.visible
                      ? 'Terlihat'
                      : 'Tidak terlihat pada pembaruan lengkap'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="pager">
        <button disabled={!after} onClick={() => changePage('')}>
          Halaman pertama
        </button>
        <button
          disabled={!page || page.rows.length < 51}
          onClick={() => changePage(page!.rows[49].id)}
        >
          Berikutnya
        </button>
      </div>
    </section></>
  );
}

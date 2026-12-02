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
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Shipment dari sumber</h2>
          {page?.latest && (
            <p>
              {page.latest.records} shipment pada capture{' '}
              {time.format(new Date(page.latest.capture))} WIB · Publikasi{' '}
              {time.format(new Date(page.latest.published))} WIB
            </p>
          )}
        </div>
      </div>
      <div className="filters">
        <label>
          Cari toko atau shipment
          <input
            type="search"
            value={query}
            onChange={(e) => {
              changePage('');
              setQuery(e.target.value);
            }}
          />
        </label>
      </div>
      {error ? (
        <p role="alert">Snapshot gagal dimuat.</p>
      ) : !page ? (
        <p>Memuat snapshot…</p>
      ) : !page.rows.length ? (
        <p className="empty">Tidak ada shipment yang sesuai.</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Shipment</th>
                <th>Toko</th>
                <th>Cabang</th>
                <th>Status sumber</th>
                <th>SLA</th>
                <th>Visibilitas</th>
              </tr>
            </thead>
            <tbody>
              {page.rows.slice(0, 50).map((row) => (
                <tr key={row.id}>
                  <td>{row.id}</td>
                  <td>
                    {row.store} · {row.name}
                  </td>
                  <td>{row.branch}</td>
                  <td>{row.status}</td>
                  <td>{slaLabels[row.sla]}</td>
                  <td>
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
    </section>
  );
}

'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import { applySnapshot, initialCapture, initialRows, previewCsv, stores, type Preview, type Shipment } from '../domain/monitor';

const statusLabel = { pending: 'Belum lapor', reported: 'Sudah lapor', overdue: 'Lewat batas' };
const samplePath = '/demo/snapshot-11.csv';
const maxBytes = 1024 * 1024;
const time = (capture: string) => capture.slice(11, 16).replace(':', '.');
type Batch = { capture: string; added: number; rows: number; complete: boolean };

export default function Dashboard() {
  const [screen, setScreen] = useState<'monitor' | 'import'>('monitor');
  const [rows, setRows] = useState(initialRows);
  const [latest, setLatest] = useState(initialCapture);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [region, setRegion] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [capture, setCapture] = useState('2026-12-01T11:00');
  const [complete, setComplete] = useState(false);
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Shipment>();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const visible = rows.filter(row => {
    const store = stores.find(item => item.code === row.store)!;
    return (!region || region === store.region) && (!type || type === store.type) && (!status || status === row.status)
      && `${row.id} ${store.code} ${store.name}`.toLowerCase().includes(query.trim().toLowerCase());
  }).sort((a,b) => Number(b.status === 'overdue') - Number(a.status === 'overdue')
    || Number(b.sla === '>12 jam') - Number(a.sla === '>12 jam')
    || Number(stores.find(item => item.code === b.store)?.type === 'DS') - Number(stores.find(item => item.code === a.store)?.type === 'DS')
    || a.id.localeCompare(b.id));
  const lastPage = Math.max(1, Math.ceil(visible.length / 25));
  const currentPage = Math.min(page, lastPage);
  const pageRows = visible.slice((currentPage - 1) * 25, currentPage * 25);
  const overdue = visible.filter(row => row.status === 'overdue').length;
  const reported = visible.filter(row => row.status === 'reported').length;

  async function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setPreview(undefined);
    setError('');
    setSuccess('');
    if (!file) return;
    setLoading(true);
    try {
      if (!file.name.toLowerCase().endsWith('.csv') || !file.size || file.size > maxBytes) throw Error('Pilih CSV berukuran 1 MB atau kurang.');
      const text = new TextDecoder('utf-8', {fatal:true}).decode(await file.arrayBuffer());
      setPreview(previewCsv(text));
    } catch (problem) {
      setError(problem instanceof TypeError ? 'File harus berupa teks UTF-8.' : problem instanceof Error ? problem.message : 'CSV tidak dapat dibaca.');
    } finally {
      setLoading(false);
    }
  }
  function publish() {
    if (!preview) return;
    setError('');
    try {
      const result = applySnapshot(rows, preview, capture, latest, complete);
      setBatches([{capture, added:result.added, rows:preview.rows.length, complete}, ...batches]);
      setRows(result.rows);
      setLatest(capture);
      setPreview(undefined);
      if (input.current) input.current.value = '';
      setSuccess(`Snapshot ${time(capture)} WIB diterapkan. ${result.added} tugas baru · ${result.rows.length} tugas total.`);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Snapshot gagal diterapkan.');
    }
  }
  function showDetails(row: Shipment) {
    setSelected(row);
    dialog.current?.showModal();
  }

  return <div className="shell">
    <aside className="side">
      <div className="identity"><span className="mark" aria-hidden="true">S</span><div><strong>DasboardSAPA</strong><small>Digital Store Support</small></div></div>
      <nav aria-label="Menu utama">
        <button aria-current={screen === 'monitor' ? 'page' : undefined} onClick={() => setScreen('monitor')}>Monitoring</button>
        <button aria-current={screen === 'import' ? 'page' : undefined} onClick={() => setScreen('import')}>Impor CSV</button>
      </nav>
      <p className="side-note">Ruang kerja demo<br/>Data sintetis</p>
    </aside>
    <main>
      <header><span>OPERASIONAL DSS</span><span className="demo">DEMO</span></header>
      <div className="content">
        <div className="intro">
          <div><p className="eyebrow">1 DESEMBER 2026 · WIB</p><h1>{screen === 'monitor' ? 'Monitoring toko' : 'Impor snapshot'}</h1>
          <p>{screen === 'monitor' ? 'Pantau tugas pelaporan dan pesanan yang perlu ditindaklanjuti.' : 'Periksa isi CSV sebelum memperbarui antrean monitoring demo.'}</p></div>
          {screen === 'monitor' && <button className="primary" onClick={() => setScreen('import')}>Unggah CSV</button>}
        </div>
        {success && <p role="status" className="notice success">{success}</p>}
        {screen === 'monitor' ? <>
          <div className="snapshot"><span className="dot"/><strong>Snapshot terakhir</strong><span>{time(latest)} WIB · 1 Des 2026</span></div>
          <div className="stats" aria-label="Ringkasan sesuai filter">
            {[['Total tugas',visible.length], ['Belum lapor',visible.length-reported], ['Lewat batas',overdue], ['Sudah lapor',reported]].map(([label,value], index) =>
              <article key={label} className={index === 2 ? 'urgent' : ''}><span>{label}</span><strong>{value}</strong></article>)}
          </div>
          <section className="panel">
            <div className="panel-head"><div><h2>Antrean shipment</h2><p>Prioritas berdasarkan batas laporan, SLA, dan jenis toko.</p></div><span>{visible.length} tugas</span></div>
            <div className="filters">
              <label>Cari toko atau shipment<input type="search" placeholder="Nama, kode toko, atau ID" value={query} onChange={e => { setQuery(e.target.value); setPage(1); }}/></label>
              <label>Region<select value={region} onChange={e => { setRegion(e.target.value); setPage(1); }}><option value="">Semua region</option>{stores.map(s => <option key={s.region}>{s.region}</option>)}</select></label>
              <label>Jenis toko<select value={type} onChange={e => { setType(e.target.value); setPage(1); }}><option value="">DS dan REG</option><option>DS</option><option>REG</option></select></label>
              <label>Status<select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="">Semua status</option>{Object.entries(statusLabel).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
            </div>
            <div className="table-scroll" tabIndex={0} aria-label="Tabel antrean shipment"><table><thead><tr>{['Shipment','Toko','Region','SLA','Status laporan','Visibilitas sumber'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
              <tbody>{pageRows.map(row => {
                const store = stores.find(item => item.code === row.store)!;
                return <tr key={row.id}><td><button className="row-link" onClick={() => showDetails(row)}>{row.id}</button></td>
                  <td><strong>{store.name}</strong><small>{store.code} · {store.type}</small></td>
                  <td>{store.region}</td><td>{row.sla}</td><td><span className={`pill ${row.status}`}>{statusLabel[row.status]}</span></td>
                  <td>{row.visible ? 'Terlihat' : 'Tidak terlihat'}</td></tr>;
              })}</tbody></table></div>
            {lastPage > 1 && <div className="pager"><button disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Sebelumnya</button><span>Halaman {currentPage} dari {lastPage}</span><button disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>Berikutnya</button></div>}
            {!visible.length && <p className="empty">Tidak ada tugas yang cocok dengan filter.</p>}
          </section>
        </> : <>
          <section className="panel upload">
            <div className="panel-head"><div><h2>File CSV demo</h2><p>Maksimal 1 MB dan 5.000 baris. Gunakan template shipment sintetis.</p></div><a href={samplePath} download>Unduh contoh 5→7</a></div>
            <div className="upload-fields">
              <label>Pilih file CSV<input ref={input} type="file" accept=".csv,text/csv" onChange={loadFile} disabled={loading}/></label>
              <label>Waktu capture (WIB)<input type="datetime-local" value={capture} onChange={e => setCapture(e.target.value)}/></label>
            </div>
            <label className="check"><input type="checkbox" checked={complete} onChange={e => setComplete(e.target.checked)}/> Snapshot lengkap untuk semua toko demo</label>
            <p className="hint">Snapshot lengkap memperbarui penanda visibilitas. Tugas dan laporan lama tetap tersimpan di sesi ini.</p>
            {loading && <p role="status">Membaca CSV…</p>}
            {error && <p className="notice danger" role="alert">{error}</p>}
            {preview && <div className="preview">
              <h3>Hasil pratinjau</h3>
              <p>{preview.rows.length} shipment unik · {preview.duplicates} duplikat identik · {preview.errors.length} masalah</p>
              {preview.errors.length > 0 && <ul aria-label="Masalah CSV">{preview.errors.slice(0,8).map(message => <li key={message}>{message}</li>)}</ul>}
              {!!preview.rows.length && <div className="table-scroll"><table><thead><tr><th>Shipment</th><th>Kode toko</th><th>SLA</th></tr></thead>
                <tbody>{preview.rows.slice(0,5).map(row => <tr key={row.id}><td>{row.id}</td><td>{row.store}</td><td>{row.sla}</td></tr>)}</tbody></table></div>}
              <button className="primary" disabled={!!preview.errors.length} onClick={publish}>Terapkan ke monitoring demo</button>
            </div>}
          </section>
          <section className="panel"><div className="panel-head"><div><h2>Riwayat impor sesi ini</h2><p>Riwayat direset saat halaman dimuat ulang.</p></div></div>
            {batches.length === 0 ? <p className="empty">Belum ada impor pada sesi ini.</p> : <ul className="history">{batches.map(batch =>
              <li key={batch.capture}><strong>{time(batch.capture)} WIB</strong><span>{batch.rows} shipment · {batch.added} tugas baru · {batch.complete ? 'Lengkap' : 'Parsial'}</span></li>)}</ul>}
          </section>
        </>}
        <footer>DasboardSAPA · Demo monitoring dan impor</footer>
      </div>
    </main>
    <dialog ref={dialog} aria-labelledby="detail-heading">
      <h2 id="detail-heading">{selected?.id}</h2>
      {selected && <dl><dt>Toko</dt><dd>{stores.find(item => item.code === selected.store)?.name} · {selected.store}</dd>
        <dt>Status laporan</dt><dd>{statusLabel[selected.status]}</dd><dt>SLA sumber</dt><dd>{selected.sla}</dd>
        <dt>Visibilitas sumber</dt><dd>{selected.visible ? 'Terlihat' : 'Tidak terlihat'}</dd></dl>}
      <form method="dialog"><button>Tutup</button></form>
    </dialog>
  </div>;
}

'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { database } from '../../lib/access';

export default function SettingsPage() {
  const db = database();
  const [version, setVersion] = useState(0);
  const [labels, setLabels] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!db) return;
    let active = true;
    void db.rpc('sapa_delay_reasons').then(({ data, error }) => {
      if (!active) return;
      if (error) setMessage('Daftar gagal dimuat. Muat ulang halaman.');
      else {
        setVersion(data.version);
        setLabels(data.labels.join('\n'));
      }
    });
    return () => { active = false; };
  }, [db]);

  return <main className="content">
    <Link href="/">← Kembali ke pesanan</Link>
    <h1>Alasan keterlambatan</h1>
    <section className="panel reason-settings">
      <h2>Pilihan di FormSAPA</h2>
      <form onSubmit={async event => {
        event.preventDefault();
        if (!db || !version) return;
        const choices = labels.split('\n').map(label => label.trim()).filter(Boolean);
        if (!choices.length || choices.length > 60 || choices.some(label => label.length > 100) ||
            new Set(choices.map(label => label.toLowerCase())).size !== choices.length) {
          setMessage('Isi 1–60 alasan unik, maksimal 100 karakter per alasan.');
          return;
        }
        setBusy(true);
        try {
          const { data, error } = await db.rpc('sapa_manage_delay_reasons', { p_version: version, p_labels: choices });
          if (error) setMessage(error.message.includes('Reload settings') ? 'Daftar sudah berubah. Muat ulang sebelum mengedit.' : 'Gagal menyimpan alasan.');
          else { setVersion(data); setLabels(choices.join('\n')); setMessage('Pilihan tersimpan dan tersedia untuk laporan baru.'); }
        } finally { setBusy(false); }
      }}>
        <label>Daftar alasan (satu per baris)
          <textarea rows={7} readOnly={!version} disabled={busy} value={labels} onChange={event => setLabels(event.target.value)} />
        </label>
        <button className="primary" disabled={busy || !version}>Simpan daftar</button>
      </form>
      <p role="status">{db ? message : 'Layanan pengaturan belum tersedia.'}</p>
    </section>
  </main>;
}

'use client';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState, type ReactNode } from 'react';

export type Access = {
  role: 'store' | 'dss' | 'importer';
  scope: string;
  today: string;
  now: string;
  cutoff: string;
  require_condition: boolean;
};
export type Item = {
  id: number;
  shipment: string;
  day: string;
  name: string;
  store: string;
  region: string;
  status: string;
  sla: number;
  visible: boolean;
  version: number | null;
  payload: Record<string, string> | null;
  first_at: string | null;
  carry: boolean;
  cutoff_at: string;
  last_seen: string;
};
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
let client: SupabaseClient | undefined;
export function database() {
  if (url && key)
    client ??= createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  return client;
}

export function PublicPortal({
  store,
  children,
}: {
  store: boolean;
  children: (db: SupabaseClient, access: Access) => ReactNode;
}) {
  const db = database();
  const [settings, setSettings] = useState<Access | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState('');
  const [stores, setStores] = useState<{ store: string; name: string }[]>([]);
  const [searchError, setSearchError] = useState(false);
  useEffect(() => {
    if (!db) return;
    let active = true;
    const load = () =>
      db.rpc('sapa_open_session').then(({ data, error }) => {
        if (active) {
          setSettings(data);
          setError(!!error);
        }
      });
    void load();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [db]);
  useEffect(() => {
    if (!db || !store || scope || !query.trim()) return;
    let active = true;
    const timer = setTimeout(() => {
      void db
        .rpc('sapa_open_stores', { p_query: query })
        .then(({ data, error }) => {
          if (active) {
            setStores(data ?? []);
            setSearchError(!!error);
          }
        });
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [db, store, scope, query]);
  if (!db || error)
    return (
      <p role="alert">
        Layanan data belum tersedia. Muat ulang untuk mencoba lagi.
      </p>
    );
  if (store && !scope)
    return (
      <section>
        <h1>Pelaporan toko</h1>
        <label>
          Cari kode atau nama toko
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setStores([]);
              setSearchError(false);
            }}
          />
        </label>
        {searchError && <p role="alert">Pencarian gagal. Coba lagi.</p>}
        {query.trim() &&
          stores.map((s) => (
            <button key={s.store} onClick={() => setScope(s.store)}>
              {s.store} · {s.name}
            </button>
          ))}
        {query.trim() && !searchError && !stores.length && (
          <p>Belum ada toko yang ditampilkan.</p>
        )}
      </section>
    );
  if (!settings) return <p role="status">Memuat data…</p>;
  return (
    <>
      {store && (
        <button
          onClick={() => {
            setScope('');
            setQuery('');
            setStores([]);
          }}
        >
          Ganti toko
        </button>
      )}
      {children(db, { ...settings, scope, role: store ? 'store' : 'importer' })}
    </>
  );
}
export function useTasks(
  db: SupabaseClient,
  date: string,
  query: string,
  reported: boolean | null = null,
  store: string | null = null,
) {
  const [after, setAfter] = useState(0);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    items: Item[];
    error: boolean;
  }>();
  const key = JSON.stringify([date, query, after, reload, reported]);
  useEffect(() => {
    let active = true;
    function load() {
      void db
        .rpc('sapa_open_tasks', {
          p_store: store,
          p_day: date,
          p_after: after,
          p_query: query.trim(),
          p_reported: reported,
        })
        .then(({ data, error }) => {
          if (active) setResult({ key, items: data ?? [], error: !!error });
        });
    }
    const timer = setTimeout(load, 150);
    const poll = setInterval(() => {
      if (!document.hidden) load();
    }, 30000);
    return () => {
      active = false;
      clearTimeout(timer);
      clearInterval(poll);
    };
  }, [db, date, query, after, key, reported, store]);
  const current = result?.key === key ? result : undefined;
  return {
    rows: current?.items.slice(0, 50) ?? [],
    loading: !current,
    error: current?.error,
    more: (current?.items.length ?? 0) > 50,
    after,
    setAfter,
    refresh: () => setReload((n) => n + 1),
  };
}

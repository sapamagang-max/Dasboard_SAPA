'use client';
import {
  createClient,
  type SupabaseClient,
  type Session,
} from '@supabase/supabase-js';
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
function database() {
  if (url && key && !client) {
    // Supabase Studio invitations have no browser-generated PKCE challenge.
    const invitation =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.hash.slice(1)).get('type') === 'invite';
    client = createClient(url, key, {
      auth: { flowType: invitation ? 'implicit' : 'pkce' },
    });
  }
  return client;
}
export function AccessGate({
  store,
  publicEntry,
  children,
}: {
  store: boolean;
  publicEntry: ReactNode;
  children: (db: SupabaseClient, access: Access) => ReactNode;
}) {
  const [session, setSession] = useState<Session | null>(null);
  const [assignment, setAccess] = useState<{
    uid: string;
    grant: Access | null;
  } | null>(null);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const db = database();
    if (!db) return;
    const { data } = db.auth.onAuthStateChange((_event, value) =>
      setSession(value),
    );
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (session)
        void database()
          ?.rpc('sapa_session')
          .then(({ data, error }) => {
            if (active) {
              setAccess({ uid: session.user.id, grant: error ? null : data });
              setMessage(
                error
                  ? 'Layanan data belum tersedia.'
                  : !data
                    ? 'Akun belum memiliki penugasan. Hubungi administrator.'
                    : '',
              );
            }
          });
    };
    refresh();
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [session]);
  const access =
    assignment?.uid === session?.user.id ? assignment?.grant : null;
  if (!session) return publicEntry;
  const db = database();
  if (!db) return publicEntry;
  if (access && (store ? access.role === 'store' : access.role !== 'store'))
    return (
      <>
        <div className="actions">
          <span>{access.scope}</span>
          <button onClick={() => void db.auth.signOut({ scope: 'local' })}>
            Keluar
          </button>
        </div>
        {children(db, access)}
      </>
    );
  return (
    <section>
      <p role="status">
        {message ||
          (access
            ? 'Penugasan akun tidak sesuai portal ini.'
            : 'Memeriksa penugasan akun…')}
      </p>
      <button onClick={() => void db.auth.signOut({ scope: 'local' })}>
        Keluar
      </button>
    </section>
  );
}

export function SignInForm() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  if (!url || !key) {
    return <p role="status">Layanan verifikasi belum dikonfigurasi.</p>;
  }

  return (
    <>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const db = database();
          if (!db) return;
          setBusy(true);
          setMessage('');
          try {
            const { error } = await db.auth.signInWithOtp({
              email: email.trim(),
              options: {
                shouldCreateUser: false,
                emailRedirectTo: window.location.origin,
              },
            });
            setMessage(
              error?.status === 429
                ? 'Pengiriman email dibatasi sementara. Buka tautan masuk terakhir pada browser yang sama, atau coba lagi nanti.'
                : error
                  ? 'Permintaan belum berhasil. Periksa kembali atau hubungi administrator.'
                  : 'Periksa email untuk tautan masuk dan buka di browser ini.',
            );
          } catch {
            setMessage('Koneksi ke layanan login terputus. Periksa jaringan Anda.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Email akun terdaftar
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <button disabled={busy} className="primary">
          Kirim tautan masuk
        </button>
      </form>
      <p role="status">{message}</p>
    </>
  );
}
export function useTasks(
  db: SupabaseClient,
  date: string,
  query: string,
  reported: boolean | null = null,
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
        .rpc('sapa_tasks', {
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
  }, [db, date, query, after, key, reported]);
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

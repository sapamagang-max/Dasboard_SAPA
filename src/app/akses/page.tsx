import Link from 'next/link';
import { SignInForm } from '../../lib/access';

export const metadata = { title: 'Akses ruang kerja petugas · DasboardSAPA' };

export default function AccessPage() {
  return (
    <main className="content">
      <section className="panel entry-panel">
        <h1>Akses ruang kerja petugas</h1>
        <SignInForm />
        <Link className="entry-link" href="/">Kembali ke beranda</Link>
      </section>
    </main>
  );
}

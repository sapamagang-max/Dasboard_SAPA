import './globals.css';

export const metadata = {
  title: 'DasboardSAPA · Monitoring DSS',
  description: 'DasboardSAPA demo untuk monitoring tugas toko dan impor snapshot sintetis.',
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="id"><body>{children}</body></html>;
}

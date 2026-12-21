import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Administración' };

const SECTIONS = [
  { href: '#resumen', label: 'Resumen' },
  { href: '#negocios', label: 'Negocios' },
  { href: '#planes', label: 'Planes' },
  { href: '#auditoria', label: 'Auditoría' },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <header className="wrap topbar">
        <Link className="brand" href="/" style={{ textDecoration: 'none' }}>
          <span className="brand-mark" aria-hidden="true">
            P
          </span>
          Control de Pedidos
        </Link>
        <span className="pill">Panel SaaS</span>
      </header>
      <nav className="wrap admin-nav" aria-label="Secciones del panel SaaS">
        {SECTIONS.map((section) => (
          <a key={section.href} href={section.href} className="admin-nav-link">
            {section.label}
          </a>
        ))}
      </nav>
      <main className="wrap panel-main">{children}</main>
      <footer className="wrap footer">
        <div className="footer-row">
          <span>Panel SaaS · administración de la plataforma</span>
          <span>
            Estado del servicio: <Link href="/api/v1/healthz">/api/v1/healthz</Link>
          </span>
        </div>
      </footer>
    </div>
  );
}

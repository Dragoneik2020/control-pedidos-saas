import type { Metadata } from 'next';
import Link from 'next/link';
import { apiGet, PUBLIC_API } from '../../lib/api';
import ImpersonationBanner from './impersonation-banner';

export const metadata: Metadata = { title: 'Administración' };

const SECTIONS = [
  { href: '#resumen', label: 'Resumen' },
  { href: '#negocios', label: 'Negocios' },
  { href: '#planes', label: 'Planes' },
  { href: '#auditoria', label: 'Auditoría' },
];

interface MeResponse {
  user: { name: string | null; email: string };
  platformRole: string | null;
  impersonation?: { tenantId: string; tenantSlug: string; tenantName: string } | null;
  memberships?: Array<{ tenantSlug: string }>;
}

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = await apiGet<MeResponse>('/api/v1/auth/me');
  const platformRole = me.data?.platformRole ?? null;
  const allowed = platformRole === 'admin' || platformRole === 'support';
  const membership = me.data?.memberships?.[0] ?? null;

  return (
    <div className="shell">
      <header className="wrap topbar admin-topbar">
        <Link className="brand" href="/" style={{ textDecoration: 'none' }}>
          <span className="brand-mark" aria-hidden="true">
            P
          </span>
          Control de Pedidos
        </Link>
        {allowed ? (
          <nav className="admin-nav" aria-label="Secciones del panel SaaS">
            {SECTIONS.map((section) => (
              <a key={section.href} href={section.href} className="admin-nav-link">
                {section.label}
              </a>
            ))}
            {membership ? (
              <Link href={`/${membership.tenantSlug}`} className="admin-nav-link">
                Mi negocio
              </Link>
            ) : null}
          </nav>
        ) : null}
        <div className="topbar-actions">
          <span className="pill">
            Panel SaaS{allowed ? ` · ${platformRole === 'admin' ? 'Admin' : 'Soporte'}` : ''}
          </span>
          {allowed ? (
            <form action={`${PUBLIC_API}/api/v1/auth/logout`} method="post">
              <button className="button button-ghost" type="submit">
                Cerrar sesión
              </button>
            </form>
          ) : null}
        </div>
      </header>

      {allowed ? (
        <main className="wrap panel-main admin-main">
          {me.data?.impersonation ? <ImpersonationBanner tenantName={me.data.impersonation.tenantName} /> : null}
          {children}
        </main>
      ) : (
        <main className="wrap panel-main">
          <section className="panel-card panel-wide">
            <h2>Acceso restringido</h2>
            <p>Este panel es solo para administradores de la plataforma.</p>
            {me.data ? (
              <p>
                Tu cuenta ({me.data.user.email}) no tiene rol de plataforma.
              </p>
            ) : (
              <p>Inicia sesión con una cuenta autorizada.</p>
            )}
            <Link className="button button-primary" href="/login">
              Iniciar sesión
            </Link>
          </section>
        </main>
      )}

      <footer className="wrap footer">
        <div className="footer-row">
          <span>
            Panel SaaS · administración de la plataforma · <Link href="/terminos">Términos del servicio</Link>
          </span>
          <span>
            Estado del servicio: <Link href="/api/v1/healthz">/api/v1/healthz</Link>
          </span>
        </div>
      </footer>
    </div>
  );
}

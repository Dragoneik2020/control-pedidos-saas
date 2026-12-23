import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiGet, PUBLIC_API } from '../../lib/api';
import type { TenantPanelData } from '../../lib/panel-types';
import ImpersonationBanner from '../admin/impersonation-banner';
import InstallButton from '../install-button';
import PanelNav from './panel-nav';

export const metadata: Metadata = { title: 'Panel del negocio' };

interface MeResponse {
  platformRole: string | null;
  impersonation: { tenantId: string; tenantSlug: string; tenantName: string } | null;
}

export default async function TenantLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [res, me] = await Promise.all([
    apiGet<TenantPanelData>(`/api/v1/tenants/by-slug/${encodeURIComponent(slug)}`),
    apiGet<MeResponse>('/api/v1/auth/me'),
  ]);
  if (!res.ok || !res.data) notFound();
  const { tenant } = res.data;
  const platformRole = me.data?.platformRole ?? null;
  const isPlatformAdmin = platformRole === 'admin' || platformRole === 'support';
  const impersonation = me.data?.impersonation ?? null;

  return (
    <div className="shell">
      <header className="wrap topbar">
        <Link className="brand" href="/" style={{ textDecoration: 'none' }}>
          <span className="brand-mark" aria-hidden="true">
            P
          </span>
          Control de Pedidos
        </Link>
        <div className="topbar-actions">
          <InstallButton />
          {isPlatformAdmin ? (
            <Link className="button button-ghost" href="/admin">
              Panel SaaS
            </Link>
          ) : null}
          <span className="pill">
            <span className="pill-dot" aria-hidden="true" />
            {tenant.name}
          </span>
          <form action={`${PUBLIC_API}/api/v1/auth/logout`} method="post">
            <button className="button button-ghost" type="submit">
              Cerrar sesión
            </button>
          </form>
        </div>
      </header>
      {impersonation && impersonation.tenantId === tenant.id ? (
        <div className="wrap">
          <ImpersonationBanner tenantName={tenant.name} />
        </div>
      ) : null}
      {tenant.status === 'suspended' || tenant.status === 'canceled' ? (
        <div className="wrap">
          <p className="notice notice-error" role="status">
            Este negocio está {tenant.status === 'suspended' ? 'suspendido' : 'cancelado'}. Puedes revisar tus
            pedidos, pero no crear ni modificar datos. Contacta al soporte para reactivarlo.
          </p>
        </div>
      ) : null}
      <main className="wrap panel-main">{children}</main>
      <PanelNav slug={slug} />
      <footer className="wrap footer">
        <div className="footer-row">
          <span>
            {tenant.name} · {tenant.plan.name} · <Link href="/terminos">Términos del servicio</Link>
          </span>
          <span>
            Estado del servicio: <Link href="/api/v1/healthz">/api/v1/healthz</Link>
          </span>
        </div>
      </footer>
    </div>
  );
}

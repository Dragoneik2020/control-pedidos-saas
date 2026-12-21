import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';

const INTERNAL_API = (process.env.API_INTERNAL_URL ?? process.env.API_URL ?? 'http://localhost:3001').replace(
  /\/+$/,
  '',
);

interface TenantPanelData {
  tenant: {
    id: string;
    name: string;
    slug: string;
    status: string;
    timezone: string;
    countryCode: string;
    plan: { code: string; name: string };
  };
  role: string;
}

export const metadata: Metadata = { title: 'Panel del negocio' };

const ROLE_LABEL: Record<string, string> = {
  owner: 'Dueño',
  admin: 'Administrador',
  operator: 'Operador',
};

export default async function TenantPanelPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const res = await fetch(`${INTERNAL_API}/api/v1/tenants/by-slug/${encodeURIComponent(slug)}`, {
    headers: { cookie: (await cookies()).toString() },
    cache: 'no-store',
  });
  if (!res.ok) notFound();
  const { tenant, role } = (await res.json()) as TenantPanelData;

  return (
    <div className="shell">
      <header className="wrap topbar">
        <Link className="brand" href="/" style={{ textDecoration: 'none' }}>
          <span className="brand-mark" aria-hidden="true">
            P
          </span>
          Control de Pedidos
        </Link>
        <span className="pill">
          <span className="pill-dot" aria-hidden="true" />
          {tenant.name}
        </span>
      </header>

      <main className="wrap hero">
        <p className="eyebrow">Panel del negocio</p>
        <h1>{tenant.name}</h1>
        <p className="lead">
          Bienvenido a tu panel. Aquí gestionarás tus pedidos, la agenda y la conexión con tu hoja de
          Google Drive.
        </p>

        <div className="panel-grid">
          <section className="panel-card">
            <h2>Google Drive</h2>
            <span className="pill pill-warn">Sin conectar</span>
            <p>
              Conecta tu cuenta de Google para crear la hoja de pedidos. Sin este paso no se pueden
              registrar pedidos.
            </p>
          </section>

          <section className="panel-card">
            <h2>Pedidos</h2>
            <span className="pill">0 activos</span>
            <p>Tus pedidos aparecerán aquí en cuanto conectes Drive y registres el primero.</p>
          </section>

          <section className="panel-card">
            <h2>Configuración</h2>
            <span className="pill">{tenant.plan.name}</span>
            <p>
              Zona horaria: {tenant.timezone} · País: {tenant.countryCode} · Tu rol:{' '}
              {ROLE_LABEL[role] ?? role}
            </p>
          </section>
        </div>

        <div className="actions">
          <Link className="button button-ghost" href="/">
            Volver al inicio
          </Link>
        </div>
      </main>
    </div>
  );
}

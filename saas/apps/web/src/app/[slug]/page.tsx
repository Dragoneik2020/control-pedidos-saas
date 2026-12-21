import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';

const INTERNAL_API = (process.env.API_INTERNAL_URL ?? process.env.API_URL ?? 'http://localhost:3001').replace(
  /\/+$/,
  '',
);
const PUBLIC_API = (process.env.API_URL ?? 'http://localhost:3001').replace(/\/+$/, '');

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

interface DriveStatus {
  connected: boolean;
  googleEmail: string | null;
  status: string;
  sheet: { spreadsheetId: string; schemaVersion: number; status: string } | null;
}

export const metadata: Metadata = { title: 'Panel del negocio' };

const ROLE_LABEL: Record<string, string> = {
  owner: 'Dueño',
  admin: 'Administrador',
  operator: 'Operador',
};

const DRIVE_NOTICE: Record<string, { text: string; ok: boolean }> = {
  conectado: { text: 'Google Drive conectado correctamente.', ok: true },
  'hoja-creada': { text: 'Hoja de pedidos creada y vinculada.', ok: true },
  cancelado: { text: 'Cancelaste la conexión con Google.', ok: false },
  error: { text: 'No se pudo completar la conexión con Google. Inténtalo de nuevo.', ok: false },
};

export default async function TenantPanelPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ drive?: string }>;
}) {
  const { slug } = await params;
  const { drive: driveParam } = await searchParams;
  const cookie = (await cookies()).toString();

  const res = await fetch(`${INTERNAL_API}/api/v1/tenants/by-slug/${encodeURIComponent(slug)}`, {
    headers: { cookie },
    cache: 'no-store',
  });
  if (!res.ok) notFound();
  const { tenant, role } = (await res.json()) as TenantPanelData;

  const statusRes = await fetch(`${INTERNAL_API}/api/v1/tenants/${tenant.id}/google/status`, {
    headers: { cookie },
    cache: 'no-store',
  });
  const drive = statusRes.ok ? ((await statusRes.json()) as DriveStatus) : null;
  const notice = driveParam ? DRIVE_NOTICE[driveParam] : undefined;

  async function createSheet(): Promise<void> {
    'use server';
    const cookieHeader = (await cookies()).toString();
    const created = await fetch(`${INTERNAL_API}/api/v1/tenants/${tenant.id}/drive/sheets`, {
      method: 'POST',
      headers: { cookie: cookieHeader },
      cache: 'no-store',
    });
    redirect(`/${tenant.slug}?drive=${created.ok ? 'hoja-creada' : 'error'}`);
  }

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

        {notice ? (
          <p className={notice.ok ? 'notice notice-ok' : 'notice notice-error'} role="status">
            {notice.text}
          </p>
        ) : null}

        <div className="panel-grid">
          <section className="panel-card">
            <h2>Google Drive</h2>
            {drive?.connected ? (
              <>
                <span className="pill pill-ok">Conectado</span>
                <p>{drive.googleEmail ?? 'Cuenta de Google conectada'}</p>
                {drive.sheet ? (
                  <p>
                    Hoja vinculada (esquema v{drive.sheet.schemaVersion}) ·{' '}
                    <a
                      href={`https://docs.google.com/spreadsheets/d/${drive.sheet.spreadsheetId}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Abrir en Google Sheets
                    </a>
                  </p>
                ) : (
                  <form action={createSheet}>
                    <button className="button button-primary" type="submit">
                      Crear hoja de pedidos
                    </button>
                  </form>
                )}
              </>
            ) : (
              <>
                <span className="pill pill-warn">Sin conectar</span>
                <p>Conecta tu cuenta de Google para crear la hoja de pedidos del negocio.</p>
                <a
                  className="button button-primary"
                  href={`${PUBLIC_API}/api/v1/tenants/${tenant.id}/google/connect`}
                >
                  Conectar Google Drive
                </a>
              </>
            )}
          </section>

          <section className="panel-card">
            <h2>Pedidos</h2>
            <span className="pill">0 activos</span>
            <p>
              {drive?.sheet
                ? 'Tu hoja está lista: el registro de pedidos llega en la siguiente entrega.'
                : 'Conecta Drive y crea tu hoja para empezar a registrar pedidos.'}
            </p>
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

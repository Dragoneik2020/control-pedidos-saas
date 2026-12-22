import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { apiGet, INTERNAL_API, PUBLIC_API } from '../../../lib/api';
import type { DriveStatus, TenantPanelData } from '../../../lib/panel-types';

const ROLE_LABEL: Record<string, string> = {
  owner: 'Dueño',
  admin: 'Administrador',
  operator: 'Operador',
};

const DRIVE_NOTICE: Record<string, { text: string; ok: boolean }> = {
  conectado: { text: 'Google Drive conectado correctamente.', ok: true },
  'hoja-creada': { text: 'Hoja de pedidos creada y vinculada.', ok: true },
  desconectado: { text: 'Cuenta de Google desconectada.', ok: true },
  cancelado: { text: 'Cancelaste la conexión con Google.', ok: false },
  error: { text: 'No se pudo completar la conexión con Google. Inténtalo de nuevo.', ok: false },
};

export default async function ConfiguracionPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ drive?: string }>;
}) {
  const { slug } = await params;
  const { drive: driveParam } = await searchParams;
  const tenantRes = await apiGet<TenantPanelData>(`/api/v1/tenants/by-slug/${encodeURIComponent(slug)}`);
  if (!tenantRes.ok || !tenantRes.data) notFound();
  const { tenant, role } = tenantRes.data;

  const statusRes = await apiGet<DriveStatus>(`/api/v1/tenants/${tenant.id}/google/status`);
  const drive = statusRes.data;
  const notice = driveParam ? DRIVE_NOTICE[driveParam] : undefined;

  async function createSheet(): Promise<void> {
    'use server';
    const cookieHeader = (await cookies()).toString();
    const created = await fetch(`${INTERNAL_API}/api/v1/tenants/${tenant.id}/drive/sheets`, {
      method: 'POST',
      headers: { cookie: cookieHeader },
      cache: 'no-store',
    });
    redirect(`/${slug}/configuracion?drive=${created.ok ? 'hoja-creada' : 'error'}`);
  }

  async function disconnectDrive(): Promise<void> {
    'use server';
    const cookieHeader = (await cookies()).toString();
    const done = await fetch(`${INTERNAL_API}/api/v1/tenants/${tenant.id}/google/disconnect`, {
      method: 'POST',
      headers: { cookie: cookieHeader },
      cache: 'no-store',
    });
    redirect(done.ok ? '/?drive=desconectado' : `/${slug}/configuracion?drive=error`);
  }

  return (
    <>
      <p className="eyebrow">Configuración</p>
      <h1 className="panel-title">Tu negocio, a tu manera.</h1>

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
              <form action={disconnectDrive}>
                <button className="button button-ghost" type="submit">
                  Desconectar cuenta
                </button>
              </form>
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
          <h2>Datos del negocio</h2>
          <ul className="data-list">
            <li>
              <span>Nombre</span>
              <strong>{tenant.name}</strong>
            </li>
            <li>
              <span>Enlace</span>
              <strong>/{tenant.slug}</strong>
            </li>
            <li>
              <span>Zona horaria</span>
              <strong>{tenant.timezone}</strong>
            </li>
            <li>
              <span>País</span>
              <strong>{tenant.countryCode}</strong>
            </li>
            <li>
              <span>Estado</span>
              <strong>{tenant.status}</strong>
            </li>
          </ul>
        </section>

        <section className="panel-card">
          <h2>Equipo</h2>
          <span className="pill">{ROLE_LABEL[role] ?? role}</span>
          <p>Invitaciones y roles se habilitan en la siguiente entrega.</p>
        </section>

        <section className="panel-card">
          <h2>WhatsApp</h2>
          <span className="pill pill-warn">Sin conectar</span>
          <p>La conexión por QR con OpenWA llega en la Fase 2.</p>
        </section>

        <section className="panel-card">
          <h2>Plan y facturación</h2>
          <span className="pill">{tenant.plan.name}</span>
          <p>Gestión de planes y pagos disponible en la Fase 3.</p>
        </section>
      </div>
    </>
  );
}

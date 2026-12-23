import { cookies } from 'next/headers';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { apiGet, INTERNAL_API, PUBLIC_API } from '../../../lib/api';
import type { DriveStatus, TenantPanelData } from '../../../lib/panel-types';
import TeamCard, { type MemberItem, type PendingInvitation } from './team-card';
import WhatsappCard from './whatsapp-card';
import WhatsappTemplatesCard, { type TemplateItem } from './whatsapp-templates-card';

interface MeResponse {
  user: { id: string };
}

const DRIVE_NOTICE: Record<string, { text: string; ok: boolean }> = {
  conectado: { text: 'Google Drive conectado correctamente.', ok: true },
  'hoja-creada': { text: 'Hoja de pedidos creada y vinculada.', ok: true },
  'verificado-ok': { text: 'Hoja verificada: la estructura está correcta.', ok: true },
  'verificado-issues': {
    text: 'La hoja tiene problemas de estructura. Pulsa "Reparar hoja" para corregirlos.',
    ok: false,
  },
  'reparada-ok': { text: 'Hoja reparada y verificada correctamente.', ok: true },
  'reparada-issues': {
    text: 'La hoja sigue con problemas después de repararla. Revisa que tengas permisos sobre el archivo.',
    ok: false,
  },
  'hoja-vinculada': { text: 'Hoja existente vinculada correctamente.', ok: true },
  'hoja-migrada': {
    text: 'Hoja migrada a la versión nueva. Se creó una copia de respaldo en tu Drive antes de cualquier cambio.',
    ok: true,
  },
  'hoja-needs-repair': {
    text: 'La hoja quedó vinculada pero tiene problemas de estructura. Revísala y pulsa "Reparar hoja".',
    ok: false,
  },
  'vinculada-error': {
    text: 'No se pudo vincular la hoja. Revisa el enlace, que sea de tu cuenta conectada y que no tengas otra hoja ya vinculada.',
    ok: false,
  },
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

  const [meRes, membersRes, templatesRes, invitationsRes] = await Promise.all([
    apiGet<MeResponse>('/api/v1/auth/me'),
    apiGet<MemberItem[]>(`/api/v1/tenants/${tenant.id}/members`),
    apiGet<TemplateItem[]>(`/api/v1/tenants/${tenant.id}/whatsapp/templates`),
    apiGet<PendingInvitation[]>(`/api/v1/tenants/${tenant.id}/members/invitations`),
  ]);
  const invitations = invitationsRes.data ?? [];
  const members = membersRes.data ?? [];
  const canManage = role === 'owner' || role === 'admin';
  const isOwner = role === 'owner';
  const currentUserId = meRes.data?.user.id ?? '';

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

  async function sheetAction(action: 'verify' | 'repair'): Promise<void> {
    const cookieHeader = (await cookies()).toString();
    const res = await fetch(`${INTERNAL_API}/api/v1/tenants/${tenant.id}/drive/sheets/${action}`, {
      method: 'POST',
      headers: { cookie: cookieHeader },
      cache: 'no-store',
    });
    const data = res.ok ? ((await res.json()) as { ok?: boolean }) : null;
    if (action === 'verify') {
      redirect(`/${slug}/configuracion?drive=${data?.ok ? 'verificado-ok' : 'verificado-issues'}`);
    }
    redirect(`/${slug}/configuracion?drive=${data?.ok ? 'reparada-ok' : 'reparada-issues'}`);
  }

  async function verifySheet(): Promise<void> {
    'use server';
    await sheetAction('verify');
  }

  async function repairSheet(): Promise<void> {
    'use server';
    await sheetAction('repair');
  }

  async function attachSheet(formData: FormData): Promise<void> {
    'use server';
    const cookieHeader = (await cookies()).toString();
    const spreadsheetId = String(formData.get('spreadsheetId') ?? '').trim();
    const pagados = String(formData.get('pagados') ?? '').trim();
    const res = await fetch(`${INTERNAL_API}/api/v1/tenants/${tenant.id}/drive/sheets/attach`, {
      method: 'POST',
      headers: { cookie: cookieHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ spreadsheetId, ...(pagados ? { pagadosMap: pagados } : {}) }),
      cache: 'no-store',
    });
    const data = res.ok
      ? ((await res.json()) as { ok?: boolean; migrated?: boolean })
      : null;
    const key = !res.ok
      ? 'vinculada-error'
      : data?.migrated
        ? 'hoja-migrada'
        : data?.ok
          ? 'hoja-vinculada'
          : 'hoja-needs-repair';
    redirect(`/${slug}/configuracion?drive=${key}`);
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
                <>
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
                  <div className="form-row sheet-actions">
                    <form action={verifySheet}>
                      <button className="button button-ghost" type="submit">
                        Verificar hoja
                      </button>
                    </form>
                    <form action={repairSheet}>
                      <button className="button button-ghost" type="submit">
                        Reparar hoja
                      </button>
                    </form>
                  </div>
                </>
              ) : (
                <>
                  <form action={createSheet}>
                    <button className="button button-primary" type="submit">
                      Crear hoja de pedidos
                    </button>
                  </form>
                  <form action={attachSheet} className="attach-form">
                    <div className="field">
                      <label htmlFor="spreadsheetId">¿Ya tienes una hoja? Vincúlala</label>
                      <input
                        id="spreadsheetId"
                        name="spreadsheetId"
                        placeholder="https://docs.google.com/spreadsheets/d/… o el ID"
                        required
                      />
                      <p className="field-hint">
                        Si es de la app antigua, se migra automáticamente. Antes de escribir nada se crea una copia de
                        respaldo en tu Drive.
                      </p>
                    </div>
                    <div className="field">
                      <label htmlFor="pagados">Pedidos ya pagados (opcional)</label>
                      <input id="pagados" name="pagados" placeholder="PED-001, PED-002…" />
                      <p className="field-hint">Pega los IDs pagados exportados de la app antigua para conservarlos.</p>
                    </div>
                    <button className="button button-ghost" type="submit">
                      Vincular hoja existente
                    </button>
                  </form>
                </>
              )}
              <form action={`${PUBLIC_API}/api/v1/auth/logout`} method="post">
                <button className="button button-ghost" type="submit">
                  Cerrar sesión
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

        {membersRes.ok ? (
          <TeamCard
            tenantId={tenant.id}
            members={members}
            invitations={invitations}
            canManage={canManage}
            isOwner={isOwner}
            currentUserId={currentUserId}
          />
        ) : (
          <section className="panel-card">
            <h2>Equipo</h2>
            <p>No se pudo cargar el equipo.</p>
          </section>
        )}

        <WhatsappCard tenantId={tenant.id} canManage={canManage} isOwner={isOwner} />

        {templatesRes.ok ? (
          <WhatsappTemplatesCard tenantId={tenant.id} templates={templatesRes.data ?? []} />
        ) : null}

        <section className="panel-card">
          <h2>Plan y facturación</h2>
          <span className="pill">{tenant.plan.name}</span>
          <p>Revisa tu plan, el uso del mes y gestiona tu suscripción.</p>
          <Link className="button button-ghost" href={`/${slug}/facturacion`}>
            Ver facturación
          </Link>
        </section>
      </div>
    </>
  );
}

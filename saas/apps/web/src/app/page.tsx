import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import InstallButton from './install-button';

const INTERNAL_API = (process.env.API_INTERNAL_URL ?? process.env.API_URL ?? 'http://localhost:3001').replace(
  /\/+$/,
  '',
);
const PUBLIC_API = (process.env.API_URL ?? 'http://localhost:3001').replace(/\/+$/, '');

interface SessionUser {
  name: string | null;
  email: string;
}

interface Membership {
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  role: string;
}

interface PendingInvitation {
  id: string;
  tenantName: string;
  tenantSlug: string;
  role: string;
  expiresAt: string;
}

interface MeResponse {
  user: SessionUser;
  platformRole: string | null;
  memberships: Membership[];
  pendingInvitations: PendingInvitation[];
}

const ROLE_LABEL: Record<string, string> = {
  owner: 'Dueño',
  admin: 'Administrador',
  operator: 'Operador',
};

interface DriveStatus {
  connected: boolean;
  googleEmail: string | null;
  sheet: { spreadsheetId: string } | null;
}

/** Lee la sesión desde la API reenviando la cookie del navegador. */
async function getSession(): Promise<MeResponse | null> {
  try {
    const cookie = (await cookies()).toString();
    if (!cookie) return null;
    const res = await fetch(`${INTERNAL_API}/api/v1/auth/me`, {
      headers: { cookie },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as MeResponse;
  } catch {
    return null;
  }
}

/** Estado de Drive del negocio (para sincronizar la landing con el panel). */
async function getDriveStatus(tenantId: string): Promise<DriveStatus | null> {
  try {
    const cookie = (await cookies()).toString();
    const res = await fetch(`${INTERNAL_API}/api/v1/tenants/${tenantId}/google/status`, {
      headers: { cookie },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as DriveStatus;
  } catch {
    return null;
  }
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ drive?: string; invitacion?: string }>;
}) {
  const { drive, invitacion } = await searchParams;
  const session = await getSession();
  const user = session?.user ?? null;
  const platformRole = session?.platformRole ?? null;
  const isPlatformAdmin = platformRole === 'admin' || platformRole === 'support';
  const membership = session?.memberships[0] ?? null;
  const pendingInvitations = session?.pendingInvitations ?? [];
  const driveStatus = membership ? await getDriveStatus(membership.tenantId) : null;

  async function acceptInvitation(invitationId: string): Promise<void> {
    'use server';
    const cookie = (await cookies()).toString();
    const res = await fetch(`${INTERNAL_API}/api/v1/invitations/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ invitationId }),
    });
    if (!res.ok) redirect('/?invitacion=error');
    const data = (await res.json()) as { tenantSlug?: string };
    redirect(data.tenantSlug ? `/${data.tenantSlug}` : '/');
  }

  return (
    <div className="shell">
      <header className="wrap topbar">
        <span className="brand">
          <span className="brand-mark" aria-hidden="true">
            P
          </span>
          Control de Pedidos
        </span>
        <div className="topbar-actions">
          <InstallButton />
          {isPlatformAdmin ? (
            <Link className="button button-ghost" href="/admin">
              Panel SaaS
            </Link>
          ) : null}
          <span className="pill">
            <span className="pill-dot" aria-hidden="true" />
            {user ? (user.name ?? user.email) : 'Despliegue inicial'}
          </span>
        </div>
      </header>

      <main className="wrap hero">
        <div className="hero-grid">
          <div>
            <p className="eyebrow">Panel para negocios</p>
            <h1>Tus pedidos, en orden.</h1>
            <p className="lead">
              Activos, historial, agenda y avisos por WhatsApp en un solo lugar. Tus registros siguen
              siendo tuyos: viven en la hoja de Google Drive de tu negocio.
            </p>
            {drive === 'desconectado' ? (
              <p className="notice notice-ok" role="status">
                Cuenta de Google desconectada.
              </p>
            ) : null}
            {invitacion === 'error' ? (
              <p className="notice notice-error" role="status">
                No se pudo aceptar la invitación. Intenta de nuevo.
              </p>
            ) : null}
            {pendingInvitations.map((inv) => (
              <div key={inv.id} className="notice notice-ok invite-banner">
                <span>
                  Te invitaron a <strong>{inv.tenantName}</strong> como{' '}
                  {ROLE_LABEL[inv.role] ?? inv.role}.
                </span>
                <form action={acceptInvitation.bind(null, inv.id)}>
                  <button className="button button-primary" type="submit">
                    Aceptar invitación
                  </button>
                </form>
              </div>
            ))}
            <div className="actions">
              {user ? (
                <>
                  {membership ? (
                    <Link className="button button-primary" href={`/${membership.tenantSlug}`}>
                      Ir a mi negocio
                    </Link>
                  ) : (
                    <Link className="button button-primary" href="/onboarding">
                      Crear mi negocio
                    </Link>
                  )}
                  <form action={`${PUBLIC_API}/api/v1/auth/logout`} method="post">
                    <button className="button button-ghost" type="submit">
                      Cerrar sesión
                    </button>
                  </form>
                </>
              ) : (
                <>
                  <Link className="button button-primary" href="/login">
                    Entrar con Google
                  </Link>
                  <Link className="button button-ghost" href="/admin">
                    Panel de administración
                  </Link>
                </>
              )}
            </div>
          </div>

          {membership ? (
            <aside className="panel" aria-label="Resumen de tu negocio">
              <h2>Tu negocio</h2>
              <p className="panel-tenant">{membership.tenantName}</p>
              <div className="panel-chips">
                <span className={driveStatus?.connected ? 'pill pill-ok' : 'pill pill-warn'}>
                  {driveStatus?.connected ? 'Drive conectado' : 'Drive sin conectar'}
                </span>
                <span className={driveStatus?.sheet ? 'pill pill-ok' : 'pill'}>
                  {driveStatus?.sheet ? 'Hoja creada' : 'Sin hoja'}
                </span>
              </div>
              {driveStatus?.googleEmail ? (
                <p className="panel-muted">{driveStatus.googleEmail}</p>
              ) : null}
              <nav className="panel-links" aria-label="Accesos del panel">
                <Link href={`/${membership.tenantSlug}`}>Pedidos activos</Link>
                <Link href={`/${membership.tenantSlug}/historial`}>Historial</Link>
                <Link href={`/${membership.tenantSlug}/agenda`}>Agenda</Link>
                <Link href={`/${membership.tenantSlug}/configuracion`}>Configuración</Link>
              </nav>
            </aside>
          ) : (
            <aside className="panel" aria-label="Próximos pasos del servicio">
              <h2>Qué incluye la primera versión</h2>
              <ol className="steps">
                <li>
                  <span className="step-num">1</span>
                  <div>
                    <strong>Tu hoja en tu Drive</strong>
                    <span>Creamos la hoja con el esquema de pedidos e historial, sin pedir acceso a todo tu Drive.</span>
                  </div>
                </li>
                <li>
                  <span className="step-num">2</span>
                  <div>
                    <strong>Pedidos y agenda</strong>
                    <span>Registra pedidos, cambia su estado, marca pagos y revisa las entregas del mes.</span>
                  </div>
                </li>
                <li>
                  <span className="step-num">3</span>
                  <div>
                    <strong>WhatsApp por negocio</strong>
                    <span>Conecta tu número escaneando un código QR y avisa a tus clientes cuando su pedido avance.</span>
                  </div>
                </li>
              </ol>
            </aside>
          )}
        </div>
      </main>

      <footer className="wrap footer">
        <div className="footer-row">
          <span>
            pedidos.rincon-z.cl · <Link href="/terminos">Términos del servicio</Link>
          </span>
          <span>
            Estado del servicio: <Link href="/api/v1/healthz">/api/v1/healthz</Link>
          </span>
        </div>
      </footer>
    </div>
  );
}

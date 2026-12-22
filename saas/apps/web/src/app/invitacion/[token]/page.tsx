import Link from 'next/link';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { apiGet, INTERNAL_API, PUBLIC_API } from '../../../lib/api';

interface InvitationView {
  tenantName: string;
  tenantSlug: string;
  email: string;
  role: string;
  expiresAt: string;
  accepted: boolean;
}

interface MeResponse {
  user: { email: string };
}

const ROLE_LABEL: Record<string, string> = {
  owner: 'Dueño',
  admin: 'Administrador',
  operator: 'Operador',
};

export default async function InvitacionPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { token } = await params;
  const { error } = await searchParams;
  const invitation = await apiGet<InvitationView>(`/api/v1/invitations/${encodeURIComponent(token)}`);
  if (!invitation.ok || !invitation.data) notFound();
  const inv = invitation.data;

  const me = await apiGet<MeResponse>('/api/v1/auth/me');
  const sessionEmail = me.data?.user.email ?? null;

  async function accept(): Promise<void> {
    'use server';
    const cookieHeader = (await cookies()).toString();
    const res = await fetch(`${INTERNAL_API}/api/v1/invitations/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: cookieHeader },
      body: JSON.stringify({ token }),
      cache: 'no-store',
    });
    if (!res.ok) redirect(`/invitacion/${token}?error=1`);
    const data = (await res.json()) as { tenantSlug?: string };
    redirect(data.tenantSlug ? `/${data.tenantSlug}` : '/');
  }

  const expired = new Date(inv.expiresAt).getTime() < Date.now();

  return (
    <div className="shell">
      <header className="wrap topbar">
        <Link className="brand" href="/" style={{ textDecoration: 'none' }}>
          <span className="brand-mark" aria-hidden="true">
            P
          </span>
          Control de Pedidos
        </Link>
      </header>
      <main className="wrap simple-page">
        <section className="simple-card">
          <p className="eyebrow">Invitación</p>
          <h1>Te invitan a {inv.tenantName}</h1>
          <p>
            Rol: <strong>{ROLE_LABEL[inv.role] ?? inv.role}</strong> · Invitación para{' '}
            <strong>{inv.email}</strong>
          </p>
          {error ? (
            <p className="form-error" role="alert">
              No se pudo aceptar la invitación. Verifica que estés con la cuenta correcta o pide una
              nueva.
            </p>
          ) : null}
          {inv.accepted ? (
            <p className="notice notice-error">Esta invitación ya fue usada.</p>
          ) : expired ? (
            <p className="notice notice-error">Esta invitación expiró. Pide una nueva al negocio.</p>
          ) : !sessionEmail ? (
            <>
              <p>Entra con Google usando la cuenta {inv.email} y vuelve a este enlace para aceptar.</p>
              <Link className="button button-primary" href="/login">
                Iniciar sesión con Google
              </Link>
            </>
          ) : sessionEmail.toLowerCase() !== inv.email.toLowerCase() ? (
            <>
              <p className="notice notice-error" role="status">
                Estás conectado como {sessionEmail}, pero la invitación es para {inv.email}. Cierra
                sesión y entra con la cuenta correcta.
              </p>
              <form action={`${PUBLIC_API}/api/v1/auth/logout`} method="post">
                <button className="button button-ghost" type="submit">
                  Cerrar sesión
                </button>
              </form>
            </>
          ) : (
            <form action={accept}>
              <button className="button button-primary" type="submit">
                Aceptar invitación
              </button>
            </form>
          )}
          <Link className="back-link" href="/">
            Volver al inicio
          </Link>
        </section>
      </main>
    </div>
  );
}

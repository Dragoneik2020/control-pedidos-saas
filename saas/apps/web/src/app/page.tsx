import Link from 'next/link';
import { cookies } from 'next/headers';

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
  tenantSlug: string;
  tenantName: string;
  role: string;
}

interface MeResponse {
  user: SessionUser;
  memberships: Membership[];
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

export default async function HomePage() {
  const session = await getSession();
  const user = session?.user ?? null;
  const membership = session?.memberships[0] ?? null;

  return (
    <div className="shell">
      <header className="wrap topbar">
        <span className="brand">
          <span className="brand-mark" aria-hidden="true">
            P
          </span>
          Control de Pedidos
        </span>
        <span className="pill">
          <span className="pill-dot" aria-hidden="true" />
          {user ? (user.name ?? user.email) : 'Despliegue inicial'}
        </span>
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
        </div>
      </main>

      <footer className="wrap footer">
        <div className="footer-row">
          <span>pedidos.rincon-z.cl</span>
          <span>
            Estado del servicio: <Link href="/api/v1/healthz">/api/v1/healthz</Link>
          </span>
        </div>
      </footer>
    </div>
  );
}

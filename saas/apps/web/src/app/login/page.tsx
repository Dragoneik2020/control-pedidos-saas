import type { Metadata } from 'next';
import Link from 'next/link';
import InstallButton from '../install-button';

export const metadata: Metadata = { title: 'Iniciar sesión' };

const API_URL = process.env.API_URL ?? 'http://localhost:3001';

const ERRORES: Record<string, string> = {
  google_no_configurado: 'El acceso con Google todavía no está configurado en el servidor.',
  oauth_invalido: 'La solicitud de acceso expiró o no es válida. Inténtalo de nuevo.',
  oauth_fallido: 'No se pudo completar el inicio de sesión con Google. Inténtalo de nuevo.',
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const errorMessage = error ? (ERRORES[error] ?? 'Ocurrió un error al iniciar sesión.') : null;

  return (
    <div className="shell">
      <header className="wrap topbar">
        <Link className="brand" href="/" style={{ textDecoration: 'none' }}>
          <span className="brand-mark" aria-hidden="true">
            P
          </span>
          Control de Pedidos
        </Link>
        <InstallButton />
      </header>
      <main className="wrap simple-page">
        <section className="simple-card">
          <p className="eyebrow">Acceso</p>
          <h1>Iniciar sesión</h1>
          <p>Entra con tu cuenta de Google para administrar los pedidos de tu negocio.</p>
          {errorMessage ? (
            <p role="alert" style={{ color: '#f2b8b5' }}>
              {errorMessage}
            </p>
          ) : null}
          <a className="button button-primary" href={`${API_URL}/api/v1/auth/google`}>
            Continuar con Google
          </a>
          <Link className="back-link" href="/">
            Volver al inicio
          </Link>
        </section>
      </main>
    </div>
  );
}

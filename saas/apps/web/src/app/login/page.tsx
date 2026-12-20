import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Iniciar sesión' };

export default function LoginPage() {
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
          <p className="eyebrow">Acceso</p>
          <h1>Iniciar sesión con Google</h1>
          <p>
            El acceso con tu cuenta de Google se habilita en la siguiente entrega de la Fase 1, junto con la
            creación del negocio y el asistente de configuración de Drive.
          </p>
          <Link className="back-link" href="/">
            Volver al inicio
          </Link>
        </section>
      </main>
    </div>
  );
}

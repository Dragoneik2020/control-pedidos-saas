import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Iniciar sesiÃ³n' };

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
          <h1>Iniciar sesiÃ³n con Google</h1>
          <p>
            El acceso con tu cuenta de Google se habilita en  , 
            creaciÃ³n del  y el Ã³n de 
          </p>
          <Link className="back-link" href="/">
            Volver al inicio
          </Link>
        </section>
      </main>
    </div>
  );
}


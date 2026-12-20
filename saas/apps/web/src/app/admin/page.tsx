import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Administración' };

export default function AdminPage() {
  return (
    <div className="shell">
      <header className="wrap topbar">
        <Link className="brand" href="/" style={{ textDecoration: 'none' }}>
          <span className="brand-mark" aria-hidden="true">
            P
          </span>
          Control de Pedidos
        </Link>
        <span className="pill">Panel SaaS</span>
      </header>
      <main className="wrap simple-page">
        <section className="simple-card">
          <p className="eyebrow">Administración</p>
          <h1>Panel SaaS en preparación</h1>
          <p>
            Aquí se gestionarán los negocios, los planes, el uso mensual y la auditoría. Se habilita en la Fase 3,
            después de los paneles de negocio y la integración con WhatsApp.
          </p>
          <Link className="back-link" href="/">
            Volver al inicio
          </Link>
        </section>
      </main>
    </div>
  );
}

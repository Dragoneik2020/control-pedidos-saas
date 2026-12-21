import type { Metadata } from 'next';
import Link from 'next/link';
import OnboardingForm from './onboarding-form';

export const metadata: Metadata = { title: 'Crear negocio' };

export default function OnboardingPage() {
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
          <p className="eyebrow">Primer paso</p>
          <h1>Crea tu negocio</h1>
          <p>
            Con este nombre y enlace entrarás a tu panel para gestionar pedidos y conectar Google
            Drive. Podrás cambiarlo después.
          </p>
          <OnboardingForm />
        </section>
      </main>
    </div>
  );
}

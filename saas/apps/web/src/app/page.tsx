import Link from 'next/link';

export default function HomePage() {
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
          Despliegue inicial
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
              <Link className="button button-primary" href="/login">
                Entrar con Google
              </Link>
              <Link className="button button-ghost" href="/admin">
                Panel de administración
              </Link>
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

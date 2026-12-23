import type { Metadata } from 'next';
import Link from 'next/link';
import InstallButton from '../install-button';

export const metadata: Metadata = {
  title: 'Términos del servicio',
  description:
    'Condiciones de uso de Control de Pedidos, incluido el aviso sobre la integración no oficial de WhatsApp (OpenWA) y el riesgo de bloqueo del número.',
};

export default function TerminosPage() {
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
      <main className="wrap terms-page">
        <p className="eyebrow">Términos del servicio</p>
        <h1 className="panel-title">Condiciones de uso.</h1>

        <section className="panel-card terms-card">
          <h2>Aviso importante sobre WhatsApp</h2>
          <p>
            Los avisos por WhatsApp de Control de Pedidos se envían mediante <strong>OpenWA</strong>, una
            integración <strong>no oficial</strong> basada en la vinculación de un dispositivo tipo WhatsApp Web.
            No es la API oficial de WhatsApp Business ni está respaldada por Meta.
          </p>
          <p>
            Al vincular un número aceptas que el uso de una conexión no oficial puede provocar la{' '}
            <strong>restricción, suspensión o bloqueo del número</strong> por parte de WhatsApp/Meta, así como
            cambios o interrupciones del servicio ajenos a nosotros. Te recomendamos usar un número dedicado al
            negocio, no el personal, y revisar las condiciones de WhatsApp aplicables en tu país.
          </p>
          <p>
            El envío masivo, el spam o los mensajes a personas que no esperan tus avisos aumentan ese riesgo.
            Control de Pedidos aplica límites de velocidad y cuotas mensuales según tu plan, pero no garantiza la
            entrega ni la continuidad del número.
          </p>
        </section>

        <section className="panel-card terms-card">
          <h2>Uso del servicio</h2>
          <p>
            Control de Pedidos es una herramienta para registrar pedidos, organizar entregas y avisar a tus
            clientes por WhatsApp. Tus registros se guardan en la hoja de Google Drive del negocio y los datos de
            cuenta y envío se procesan en nuestros servidores para operar el servicio.
          </p>
          <p>
            Eres responsable del contenido de los mensajes que envías, de contar con el consentimiento de tus
            clientes para escribirles y de cumplir la normativa de protección de datos y comunicaciones que te
            aplique.
          </p>
          <p>
            El acceso a la plataforma es personal. Si compartes un negocio con tu equipo, cada persona debe usar
            su propia cuenta.
          </p>
        </section>

        <section className="panel-card terms-card">
          <h2>Planes, pagos y disponibilidad</h2>
          <p>
            Los planes, cuotas y precios se muestran en el panel de facturación de cada negocio. El servicio puede
            interrumpirse por mantenimiento o por causas ajenas a nosotros; revisa el estado en{' '}
            <Link href="/api/v1/healthz">/api/v1/healthz</Link>.
          </p>
          <p>
            Puedes dejar de usar el servicio cuando quieras. Al cancelar, tus pedidos siguen en tu hoja de Google
            Drive.
          </p>
        </section>

        <Link className="back-link" href="/">
          Volver al inicio
        </Link>
      </main>
    </div>
  );
}

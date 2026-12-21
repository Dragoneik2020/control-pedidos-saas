export default function AdminPage() {
  return (
    <>
      <section id="resumen" className="panel-card panel-wide">
        <h2>Resumen</h2>
        <p>
          Métricas de la plataforma: negocios activos, altas del mes, pedidos creados y mensajes
          enviados. Se habilita con la autenticación de administradores de plataforma (Fase 3).
        </p>
      </section>

      <section id="negocios" className="panel-card panel-wide">
        <h2>Negocios</h2>
        <p>
          Listado de negocios con estado, plan, conexiones de Drive y WhatsApp, y acciones de
          suspensión o impersonación con auditoría.
        </p>
      </section>

      <section id="planes" className="panel-card panel-wide">
        <h2>Planes</h2>
        <p>Administración de planes, precios en CLP y límites por plan.</p>
      </section>

      <section id="auditoria" className="panel-card panel-wide">
        <h2>Auditoría</h2>
        <p>Registro de acciones por negocio, actor y fecha, con impersonaciones resaltadas.</p>
      </section>
    </>
  );
}

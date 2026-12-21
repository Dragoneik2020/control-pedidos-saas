import { notFound } from 'next/navigation';
import { apiGet, formatClp, formatDay } from '../../../lib/api';
import type { AgendaDay, TenantPanelData } from '../../../lib/panel-types';

export default async function AgendaPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const tenantRes = await apiGet<TenantPanelData>(`/api/v1/tenants/by-slug/${encodeURIComponent(slug)}`);
  if (!tenantRes.ok || !tenantRes.data) notFound();
  const tenant = tenantRes.data.tenant;

  const agenda = await apiGet<AgendaDay[]>(`/api/v1/tenants/${tenant.id}/agenda`);
  const days = agenda.data ?? [];

  return (
    <>
      <p className="eyebrow">Agenda</p>
      <h1 className="panel-title">Entregas por día.</h1>

      {!agenda.ok ? (
        <section className="panel-card panel-wide">
          <h2>Agenda no disponible</h2>
          <p>Conecta Google Drive y crea la hoja de pedidos para ver tus entregas.</p>
        </section>
      ) : days.length === 0 ? (
        <section className="panel-card panel-wide">
          <h2>Sin entregas agendadas</h2>
          <p>Los pedidos con fecha de entrega aparecerán agrupados por día.</p>
        </section>
      ) : (
        <div className="agenda-list">
          {days.map((day) => {
            const total = day.orders.reduce((sum, o) => sum + o.amount * o.quantity, 0);
            return (
              <section key={day.date} className="panel-card">
                <header className="agenda-head">
                  <h2>{formatDay(day.date)}</h2>
                  <span className="pill">
                    {day.orders.length} pedido{day.orders.length === 1 ? '' : 's'}
                  </span>
                </header>
                <p>{formatClp(total)} en total</p>
                <ul className="agenda-items">
                  {day.orders.map((order) => (
                    <li key={order.id}>
                      <span className="order-id">{order.id}</span>
                      <span>{order.client}</span>
                      <span>{order.product}</span>
                      <span className="order-status">{order.status}</span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}

import { notFound } from 'next/navigation';
import { apiGet } from '../../../lib/api';
import type { OrdersListResult, TenantPanelData } from '../../../lib/panel-types';
import OrderCard from '../order-card';

export default async function HistorialPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const tenantRes = await apiGet<TenantPanelData>(`/api/v1/tenants/by-slug/${encodeURIComponent(slug)}`);
  if (!tenantRes.ok || !tenantRes.data) notFound();
  const { tenant, role } = tenantRes.data;
  const canDelete = role === 'owner' || role === 'admin';

  const orders = await apiGet<OrdersListResult>(`/api/v1/tenants/${tenant.id}/orders?scope=history`);
  const items = orders.data?.items ?? [];

  return (
    <>
      <p className="eyebrow">Historial</p>
      <h1 className="panel-title">Pedidos terminados.</h1>

      {!orders.ok ? (
        <section className="panel-card panel-wide">
          <h2>Historial no disponible</h2>
          <p>Conecta Google Drive y crea la hoja de pedidos para ver tu historial.</p>
        </section>
      ) : items.length === 0 ? (
        <section className="panel-card panel-wide">
          <h2>Sin pedidos en el historial</h2>
          <p>Los pedidos entregados o cancelados se archivan aquí.</p>
        </section>
      ) : (
        <div className="order-list">
          {items.map((order) => (
            <OrderCard key={order.id} order={order} tenantId={tenant.id} slug={slug} canDelete={canDelete} />
          ))}
        </div>
      )}
    </>
  );
}

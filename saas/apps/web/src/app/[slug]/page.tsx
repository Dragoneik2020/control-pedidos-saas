import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiGet, formatClp } from '../../lib/api';
import type { OrdersListResult, TenantPanelData } from '../../lib/panel-types';
import OrderCard from './order-card';

export default async function ActivosPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const tenantRes = await apiGet<TenantPanelData>(`/api/v1/tenants/by-slug/${encodeURIComponent(slug)}`);
  if (!tenantRes.ok || !tenantRes.data) notFound();
  const { tenant, role } = tenantRes.data;
  const canDelete = role === 'owner' || role === 'admin';

  const orders = await apiGet<OrdersListResult>(`/api/v1/tenants/${tenant.id}/orders?scope=active`);

  if (!orders.ok || !orders.data) {
    return (
      <section className="panel-card panel-wide">
        <h2>Pedidos activos</h2>
        <span className="pill pill-warn">Drive pendiente</span>
        <p>Conecta tu Google Drive y crea la hoja de pedidos para empezar a registrar pedidos.</p>
        <Link className="button button-primary" href={`/${slug}/configuracion`}>
          Ir a configuración
        </Link>
      </section>
    );
  }

  const items = orders.data.items;
  const completados = items.filter((o) => o.status === 'Completado').length;
  const porCobrar = items.filter((o) => !o.paid).reduce((sum, o) => sum + o.amount * o.quantity, 0);

  return (
    <>
      <p className="eyebrow">Pedidos activos</p>
      <h1 className="panel-title">Tu día, en orden.</h1>

      <div className="actions panel-actions">
        <Link className="button button-primary" href={`/${slug}/nuevo`}>
          + Nuevo pedido
        </Link>
      </div>

      <div className="kpi-grid">
        <div className="kpi">
          <span className="kpi-value">{items.length}</span>
          <span className="kpi-label">Activos</span>
        </div>
        <div className="kpi">
          <span className="kpi-value">{completados}</span>
          <span className="kpi-label">Listos</span>
        </div>
        <div className="kpi">
          <span className="kpi-value">{formatClp(porCobrar)}</span>
          <span className="kpi-label">Por cobrar</span>
        </div>
      </div>

      {orders.data.issues.length > 0 ? (
        <p className="notice notice-error" role="status">
          La hoja tiene {orders.data.issues.length} problema(s): {orders.data.issues[0].message}{' '}
          <Link href={`/${slug}/configuracion`}>Revisar en configuración</Link>
        </p>
      ) : null}

      {items.length === 0 ? (
        <section className="panel-card panel-wide">
          <h2>Sin pedidos activos</h2>
          <p>Cuando registres un pedido aparecerá aquí, ordenado por fecha de entrega.</p>
        </section>
      ) : (
        <div className="order-list">
          {[...items]
            .sort((a, b) => (a.deliveryDate ?? '9999').localeCompare(b.deliveryDate ?? '9999'))
            .map((order) => (
              <OrderCard key={order.id} order={order} tenantId={tenant.id} slug={slug} canDelete={canDelete} />
            ))}
        </div>
      )}
    </>
  );
}

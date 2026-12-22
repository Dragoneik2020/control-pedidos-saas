import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiGet } from '../../../../lib/api';
import type { OrderItem, TenantPanelData } from '../../../../lib/panel-types';
import OrderForm from '../../nuevo/new-order-form';

export default async function EditarPedidoPage({
  params,
}: {
  params: Promise<{ slug: string; orderId: string }>;
}) {
  const { slug, orderId } = await params;
  const tenantRes = await apiGet<TenantPanelData>(`/api/v1/tenants/by-slug/${encodeURIComponent(slug)}`);
  if (!tenantRes.ok || !tenantRes.data) notFound();
  const tenant = tenantRes.data.tenant;

  const orderRes = await apiGet<OrderItem>(
    `/api/v1/tenants/${tenant.id}/orders/${encodeURIComponent(orderId)}`,
  );
  if (!orderRes.ok || !orderRes.data) notFound();
  const order = orderRes.data;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <p className="eyebrow">Editar pedido</p>
      <h1 className="panel-title">{order.id}</h1>
      <section className="panel-card panel-wide">
        <OrderForm tenantId={tenant.id} slug={slug} today={today} order={order} />
      </section>
      <div className="actions">
        <Link className="button button-ghost" href={`/${slug}`}>
          Volver a activos
        </Link>
      </div>
    </>
  );
}

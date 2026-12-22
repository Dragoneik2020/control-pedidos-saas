import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiGet } from '../../../lib/api';
import type { TenantPanelData } from '../../../lib/panel-types';
import NewOrderForm from './new-order-form';

export default async function NuevoPedidoPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const tenantRes = await apiGet<TenantPanelData>(`/api/v1/tenants/by-slug/${encodeURIComponent(slug)}`);
  if (!tenantRes.ok || !tenantRes.data) notFound();
  const tenant = tenantRes.data.tenant;
  const today = new Date().toISOString().slice(0, 10);

  return (
    <>
      <p className="eyebrow">Nuevo pedido</p>
      <h1 className="panel-title">Registrar pedido.</h1>
      <section className="panel-card panel-wide">
        <NewOrderForm tenantId={tenant.id} slug={slug} today={today} />
      </section>
      <div className="actions">
        <Link className="button button-ghost" href={`/${slug}`}>
          Volver a activos
        </Link>
      </div>
    </>
  );
}

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { apiGet } from '../../../lib/api';
import type { TenantPanelData } from '../../../lib/panel-types';
import BillingPanel, { type BillingData } from './billing-panel';

export const metadata: Metadata = { title: 'Facturación' };

export default async function FacturacionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const tenantRes = await apiGet<TenantPanelData>(`/api/v1/tenants/by-slug/${encodeURIComponent(slug)}`);
  if (!tenantRes.ok || !tenantRes.data) notFound();
  const { tenant, role } = tenantRes.data;

  const billingRes = await apiGet<BillingData>(`/api/v1/tenants/${tenant.id}/billing`);

  return (
    <>
      <p className="eyebrow">Facturación</p>
      <h1 className="panel-title">Tu plan y tu uso.</h1>
      {billingRes.ok && billingRes.data ? (
        <BillingPanel tenantId={tenant.id} initial={billingRes.data} canPay={role === 'owner'} />
      ) : (
        <section className="panel-card">
          <h2>Facturación</h2>
          <p>
            No se pudo cargar la facturación. Solo el dueño del negocio puede ver el plan y el uso del
            mes.
          </p>
        </section>
      )}
    </>
  );
}

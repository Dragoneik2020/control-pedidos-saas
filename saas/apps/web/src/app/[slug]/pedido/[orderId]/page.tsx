import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiGet } from '../../../../lib/api';
import type { OrderItem, TenantPanelData } from '../../../../lib/panel-types';
import {
  WA_EVENT_LABEL,
  WA_MESSAGE_STATUS_LABEL,
  formatDateTimeCl,
} from '../../../../lib/whatsapp-labels';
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
  const messages = order.whatsappMessages ?? [];

  return (
    <>
      <p className="eyebrow">Editar pedido</p>
      <h1 className="panel-title">{order.id}</h1>
      <section className="panel-card panel-wide">
        <OrderForm tenantId={tenant.id} slug={slug} today={today} order={order} />
      </section>
      <section className="panel-card panel-wide order-messages" aria-label="Avisos de WhatsApp del pedido">
        <h2>Avisos de WhatsApp</h2>
        {messages.length === 0 ? (
          <p>
            {tenant.status === 'suspended' || tenant.status === 'canceled'
              ? 'Los avisos automáticos están pausados mientras el negocio esté suspendido.'
              : 'Todavía no se han encolado avisos de WhatsApp para este pedido. Se envían al crearlo o al cambiar su estado si el negocio tiene WhatsApp conectado.'}
          </p>
        ) : (
          <ul className="order-message-list">
            {messages.map((message) => {
              const failed = message.status === 'failed' || message.status === 'dead';
              return (
                <li key={message.id} className="order-message-item">
                  <div className="order-message-head">
                    <strong>{WA_EVENT_LABEL[message.event] ?? message.event}</strong>
                    <span className={failed ? 'pill pill-warn' : message.status === 'sent' ? 'pill pill-ok' : 'pill'}>
                      {WA_MESSAGE_STATUS_LABEL[message.status] ?? message.status}
                    </span>
                  </div>
                  <p className="field-hint">
                    Creado {formatDateTimeCl(message.createdAt)}
                    {message.sentAt ? ` · Enviado ${formatDateTimeCl(message.sentAt)}` : ''}
                    {` · Intentos ${message.attempts}/${message.maxAttempts}`}
                  </p>
                  {message.lastError ? (
                    <p className="form-error" role="alert">
                      {message.lastError}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        <p className="field-hint">
          Los avisos fallidos se pueden reintentar desde{' '}
          <Link href={`/${slug}/configuracion`}>Configuración → WhatsApp</Link>.
        </p>
      </section>
      <div className="actions">
        <Link className="button button-ghost" href={`/${slug}`}>
          Volver a activos
        </Link>
      </div>
    </>
  );
}

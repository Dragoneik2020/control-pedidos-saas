'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { OrderItem } from '../../../lib/panel-types';

const STATUSES = ['Pendiente', 'En Proceso', 'Completado', 'Entregado', 'Cancelado'];
const PRIORITIES = ['Alta', 'Media', 'Baja'];

interface OrderFormProps {
  tenantId: string;
  slug: string;
  today: string;
  /** Si viene, el formulario edita ese pedido en vez de crear uno. */
  order?: OrderItem;
}

export default function OrderForm({ tenantId, slug, today, order }: OrderFormProps) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editing = Boolean(order);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setSaving(true);
    setError(null);
    const payload = {
      client: String(form.get('client') ?? ''),
      phone: String(form.get('phone') ?? '') || null,
      product: String(form.get('product') ?? ''),
      quantity: Number(form.get('quantity') ?? 1),
      amount: Number(form.get('amount') ?? 0),
      orderDate: String(form.get('orderDate') ?? today),
      deliveryDate: String(form.get('deliveryDate') ?? ''),
      priority: String(form.get('priority') ?? 'Media'),
      notes: String(form.get('notes') ?? '') || null,
    };
    try {
      const res = await fetch(
        order
          ? `/api/v1/tenants/${tenantId}/orders/${encodeURIComponent(order.id)}`
          : `/api/v1/tenants/${tenantId}/orders`,
        {
          method: order ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(order ? payload : { ...payload, status: String(form.get('status') ?? 'Pendiente') }),
        },
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        setError(typeof data.message === 'string' ? data.message : 'No se pudo guardar el pedido.');
        return;
      }
      router.push(`/${slug}`);
      router.refresh();
    } catch {
      setError('No se pudo conectar con el servidor.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="order-form" onSubmit={onSubmit}>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="order-client">Cliente *</label>
          <input
            id="order-client"
            name="client"
            required
            maxLength={120}
            placeholder="María Pérez"
            defaultValue={order?.client ?? ''}
          />
        </div>
        <div className="field">
          <label htmlFor="order-phone">Teléfono</label>
          <input
            id="order-phone"
            name="phone"
            maxLength={40}
            placeholder="+56912345678"
            defaultValue={order?.phone ?? ''}
          />
        </div>
        <div className="field">
          <label htmlFor="order-product">Producto *</label>
          <input
            id="order-product"
            name="product"
            required
            maxLength={200}
            placeholder="Torta de chocolate"
            defaultValue={order?.product ?? ''}
          />
        </div>
        <div className="field">
          <label htmlFor="order-quantity">Cantidad *</label>
          <input
            id="order-quantity"
            name="quantity"
            type="number"
            min={1}
            required
            defaultValue={order?.quantity ?? 1}
          />
        </div>
        <div className="field">
          <label htmlFor="order-amount">Monto (CLP)</label>
          <input
            id="order-amount"
            name="amount"
            type="number"
            min={0}
            step={100}
            defaultValue={order?.amount ?? 0}
          />
        </div>
        <div className="field">
          <label htmlFor="order-order-date">Fecha del pedido</label>
          <input
            id="order-order-date"
            name="orderDate"
            type="date"
            defaultValue={order?.orderDate ?? today}
          />
        </div>
        <div className="field">
          <label htmlFor="order-delivery-date">Fecha de entrega *</label>
          <input
            id="order-delivery-date"
            name="deliveryDate"
            type="date"
            required
            defaultValue={order?.deliveryDate ?? ''}
          />
        </div>
        {order ? null : (
          <div className="field">
            <label htmlFor="order-status">Estado</label>
            <select id="order-status" name="status" defaultValue="Pendiente">
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor="order-priority">Prioridad</label>
          <select id="order-priority" name="priority" defaultValue={order?.priority ?? 'Media'}>
            {PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
        <div className="field field-full">
          <label htmlFor="order-notes">Notas</label>
          <textarea
            id="order-notes"
            name="notes"
            rows={3}
            maxLength={2000}
            placeholder="Sin azúcar, retirar a las 18:00…"
            defaultValue={order?.notes ?? ''}
          />
        </div>
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="form-row">
        <button className="button button-primary" type="submit" disabled={saving}>
          {saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Guardar pedido'}
        </button>
      </div>
    </form>
  );
}

'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

const STATUSES = ['Pendiente', 'En Proceso', 'Completado', 'Entregado', 'Cancelado'];

interface OrderActionsProps {
  tenantId: string;
  orderId: string;
  status: string;
  paid: boolean;
  editHref: string;
  canDelete: boolean;
}

export default function OrderActions({
  tenantId,
  orderId,
  status,
  paid,
  editHref,
  canDelete,
}: OrderActionsProps) {
  const router = useRouter();
  const [current, setCurrent] = useState(status);
  const [isPaid, setIsPaid] = useState(paid);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function call(path: string, init: RequestInit): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/tenants/${tenantId}/orders/${encodeURIComponent(orderId)}${path}`,
        init,
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        setError(typeof data.message === 'string' ? data.message : 'No se pudo actualizar el pedido.');
        return false;
      }
      router.refresh();
      return true;
    } catch {
      setError('Sin conexión con el servidor.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  function patch(path: string, body: unknown): Promise<boolean> {
    return call(path, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async function remove(): Promise<void> {
    if (!window.confirm(`¿Eliminar el pedido ${orderId}? Esta acción no se puede deshacer.`)) return;
    const ok = await call('', { method: 'DELETE' });
    if (!ok) return;
  }

  return (
    <div className="order-actions">
      <label className="order-status-select">
        <span className="sr-only">Estado</span>
        <select
          value={current}
          disabled={busy}
          onChange={(e) => {
            const next = e.target.value;
            const previous = current;
            setCurrent(next);
            void patch('/status', { status: next }).then((ok) => {
              if (!ok) setCurrent(previous);
            });
          }}
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>
      <button
        className="button button-ghost"
        type="button"
        disabled={busy}
        onClick={() => {
          const next = !isPaid;
          setIsPaid(next);
          void patch('/paid', { paid: next }).then((ok) => {
            if (!ok) setIsPaid(!next);
          });
        }}
      >
        {isPaid ? 'Marcar no pagado' : 'Marcar pagado'}
      </button>
      <Link className="button button-ghost" href={editHref}>
        Editar
      </Link>
      {canDelete ? (
        <button className="button button-ghost" type="button" disabled={busy} onClick={() => void remove()}>
          Eliminar
        </button>
      ) : null}
      {error ? (
        <span className="form-error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

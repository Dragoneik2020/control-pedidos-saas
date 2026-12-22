'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

const STATUSES = ['Pendiente', 'En Proceso', 'Completado', 'Entregado', 'Cancelado'];

interface OrderActionsProps {
  tenantId: string;
  orderId: string;
  status: string;
  paid: boolean;
}

export default function OrderActions({ tenantId, orderId, status, paid }: OrderActionsProps) {
  const router = useRouter();
  const [current, setCurrent] = useState(status);
  const [isPaid, setIsPaid] = useState(paid);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function patch(path: string, body: unknown): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/tenants/${tenantId}/orders/${encodeURIComponent(orderId)}/${path}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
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
            void patch('status', { status: next }).then((ok) => {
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
          void patch('paid', { paid: next }).then((ok) => {
            if (!ok) setIsPaid(!next);
          });
        }}
      >
        {isPaid ? 'Marcar no pagado' : 'Marcar pagado'}
      </button>
      {error ? (
        <span className="form-error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

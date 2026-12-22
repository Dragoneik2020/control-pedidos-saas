'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

export default function TenantStatusButton({ tenantId, status }: { tenantId: string; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const suspended = status === 'suspended';

  async function toggle(): Promise<void> {
    if (!suspended && !window.confirm('¿Suspender este negocio? Sus usuarios no podrán operar.')) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/platform/tenants/${tenantId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: suspended ? 'active' : 'suspended' }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        setError(typeof data.message === 'string' ? data.message : `Error HTTP ${res.status}`);
        return;
      }
      router.refresh();
    } catch {
      setError('Sin conexión con el servidor.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-tenant-actions">
      <button className="button button-ghost" type="button" disabled={busy} onClick={() => void toggle()}>
        {busy ? 'Guardando…' : suspended ? 'Reactivar' : 'Suspender'}
      </button>
      {error ? (
        <span className="form-error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

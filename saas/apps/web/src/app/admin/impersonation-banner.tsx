'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

export default function ImpersonationBanner({ tenantName }: { tenantName: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function exitImpersonation(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/platform/impersonation', { method: 'DELETE' });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        setError(typeof data.message === 'string' ? data.message : `Error HTTP ${res.status}`);
        return;
      }
      router.push('/admin');
      router.refresh();
    } catch {
      setError('Sin conexión con el servidor.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="impersonation-banner" role="status">
      <p>
        <strong>Modo impersonación:</strong> estás viendo el panel de <strong>{tenantName}</strong> como
        administrador de plataforma. Las acciones quedan registradas en auditoría.
      </p>
      <div className="impersonation-banner-actions">
        {error ? <span className="impersonation-banner-error">{error}</span> : null}
        <button
          className="button button-ghost"
          type="button"
          disabled={busy}
          onClick={() => void exitImpersonation()}
        >
          {busy ? 'Saliendo…' : 'Salir de la impersonación'}
        </button>
      </div>
    </div>
  );
}

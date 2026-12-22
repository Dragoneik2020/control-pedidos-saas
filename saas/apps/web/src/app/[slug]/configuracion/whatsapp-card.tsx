'use client';

import { useEffect, useState } from 'react';

interface WhatsappStatus {
  connected: boolean;
  status: string;
  phone: string | null;
  qrCode: string | null;
}

const STATUS_LABEL: Record<string, string> = {
  sin_sesion: 'Sin conectar',
  creating: 'Iniciando…',
  awaiting_qr: 'Esperando escaneo del QR',
  connected: 'Conectado',
  disconnected: 'Desconectado',
  error: 'Error de conexión',
  suspended: 'Suspendido',
};

export default function WhatsappCard({ tenantId }: { tenantId: string }) {
  const [status, setStatus] = useState<WhatsappStatus | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const statusUrl = `/api/v1/tenants/${tenantId}/whatsapp/status`;

  useEffect(() => {
    let active = true;
    void (async () => {
      const res = await fetch(statusUrl);
      if (res.ok && active) setStatus((await res.json()) as WhatsappStatus);
    })();
    return () => {
      active = false;
    };
  }, [statusUrl]);

  // Mientras hay QR, refresca el estado hasta que el teléfono quede vinculado.
  useEffect(() => {
    if (!qr) return;
    const timer = setInterval(() => {
      void (async () => {
        const res = await fetch(statusUrl);
        if (!res.ok) return;
        const data = (await res.json()) as WhatsappStatus;
        setStatus(data);
        if (data.connected) setQr(null);
      })();
    }, 5000);
    return () => clearInterval(timer);
  }, [qr, statusUrl]);

  async function connect(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/tenants/${tenantId}/whatsapp/session`, { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as Partial<WhatsappStatus> & { message?: string };
      if (!res.ok) {
        setError(typeof data.message === 'string' ? data.message : 'No se pudo iniciar la sesión.');
        return;
      }
      setStatus({
        connected: Boolean(data.connected),
        status: data.status ?? 'awaiting_qr',
        phone: data.phone ?? null,
        qrCode: null,
      });
      setQr(data.qrCode ?? null);
      if (!data.qrCode && data.status !== 'connected') {
        setError('OpenWA no devolvió un QR. Intenta de nuevo en unos segundos.');
      }
    } catch {
      setError('Sin conexión con el servidor.');
    } finally {
      setBusy(false);
    }
  }

  async function close(): Promise<void> {
    if (!window.confirm('¿Detener la sesión de WhatsApp de este negocio?')) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/tenants/${tenantId}/whatsapp/session/close`, { method: 'POST' });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        setError(typeof data.message === 'string' ? data.message : 'No se pudo detener la sesión.');
        return;
      }
      setQr(null);
      setStatus({ connected: false, status: 'disconnected', phone: null, qrCode: null });
    } catch {
      setError('Sin conexión con el servidor.');
    } finally {
      setBusy(false);
    }
  }

  const connected = status?.connected ?? false;
  const label = STATUS_LABEL[status?.status ?? 'sin_sesion'] ?? status?.status ?? 'Sin conectar';

  return (
    <section className="panel-card">
      <h2>WhatsApp</h2>
      <span className={connected ? 'pill pill-ok' : 'pill pill-warn'}>{label}</span>
      {status?.phone ? <p>Número: {status.phone}</p> : null}

      {qr ? (
        <div className="qr-box">
          {/* El QR llega como data:image/png;base64 desde OpenWA */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="Código QR para vincular WhatsApp" width={220} height={220} />
          <p className="field-hint">
            Abre WhatsApp en tu teléfono → Dispositivos vinculados → Vincular dispositivo y escanea.
          </p>
        </div>
      ) : null}

      <div className="form-row">
        {connected ? (
          <button className="button button-ghost" type="button" disabled={busy} onClick={() => void close()}>
            Detener sesión
          </button>
        ) : (
          <button className="button button-primary" type="button" disabled={busy} onClick={() => void connect()}>
            {busy ? 'Generando QR…' : qr ? 'Regenerar QR' : 'Conectar WhatsApp'}
          </button>
        )}
      </div>

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}

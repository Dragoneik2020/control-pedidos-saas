'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  WA_EVENT_LABEL,
  WA_MESSAGE_STATUS_LABEL,
  WA_SESSION_STATUS_LABEL,
  formatDateTimeCl,
} from '../../../lib/whatsapp-labels';

interface WhatsappStatus {
  sessionId: string | null;
  connected: boolean;
  status: string;
  phone: string | null;
  qrCode: string | null;
  qrExpiresAt: string | null;
}

interface WaSessionView {
  id: string;
  status: string;
  phoneE164: string | null;
  lastError: string | null;
  lastSeenAt: string | null;
  connectedAt: string | null;
  qrExpiresAt: string | null;
  createdAt: string;
}

interface OutboxView {
  id: string;
  orderId: string | null;
  event: string;
  toPhoneE164: string;
  body: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
}

interface QrDialogState {
  sessionId: string | null;
  connected: boolean;
  status: string;
  phone: string | null;
  qrCode: string | null;
  expiresAt: string | null;
}

interface WhatsappCardProps {
  tenantId: string;
  canManage?: boolean;
  isOwner?: boolean;
}

async function readError(res: Response, fallback: string): Promise<string> {
  const data = (await res.json().catch(() => ({}))) as { message?: string | string[] };
  const message = Array.isArray(data.message) ? data.message.join(' ') : data.message;
  return typeof message === 'string' && message.trim() ? message : fallback;
}

function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export default function WhatsappCard({ tenantId, canManage = false, isOwner = false }: WhatsappCardProps) {
  const [session, setSession] = useState<WaSessionView | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [dialog, setDialog] = useState<QrDialogState | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [outbox, setOutbox] = useState<OutboxView[]>([]);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [showTest, setShowTest] = useState(false);
  const [testPhone, setTestPhone] = useState('');
  const [testText, setTestText] = useState('');

  const baseUrl = `/api/v1/tenants/${tenantId}/whatsapp`;

  const loadSessions = useCallback(async (): Promise<void> => {
    try {
      const res = await fetch(`${baseUrl}/sessions`, { cache: 'no-store' });
      if (!res.ok) return;
      const rows = (await res.json()) as WaSessionView[];
      setSession(rows[0] ?? null);
    } catch {
      // Sin conexión: se conserva el último estado conocido.
    } finally {
      setLoaded(true);
    }
  }, [baseUrl]);

  const loadOutbox = useCallback(async (): Promise<void> => {
    try {
      const res = await fetch(`${baseUrl}/outbox?limit=30`, { cache: 'no-store' });
      if (!res.ok) return;
      setOutbox((await res.json()) as OutboxView[]);
    } catch {
      // La bandeja se reintenta en el próximo refresco.
    }
  }, [baseUrl]);

  const refresh = useCallback(async (): Promise<void> => {
    await Promise.all([loadSessions(), loadOutbox()]);
  }, [loadSessions, loadOutbox]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 20_000);
    return () => clearInterval(timer);
  }, [refresh]);

  // Cuenta regresiva del QR abierto.
  useEffect(() => {
    if (!dialog || dialog.connected) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [dialog]);

  // Poll del estado + QR cada 4 s mientras el modal está abierto.
  const dialogSid = dialog?.sessionId ?? null;
  const dialogConnected = dialog?.connected ?? false;
  useEffect(() => {
    if (!dialogSid || dialogConnected) return;
    let active = true;
    const poll = async (): Promise<void> => {
      try {
        const res = await fetch(`${baseUrl}/sessions/${dialogSid}/qr`, { cache: 'no-store' });
        if (!active || !res.ok) return;
        const data = (await res.json()) as WhatsappStatus;
        if (!active) return;
        if (data.connected) {
          setDialog(null);
          setNotice(
            data.phone ? `WhatsApp conectado con el número ${data.phone}.` : 'WhatsApp conectado correctamente.',
          );
          await refresh();
          return;
        }
        setDialog((prev) =>
          prev && prev.sessionId === dialogSid
            ? {
                sessionId: dialogSid,
                connected: false,
                status: data.status,
                phone: data.phone ?? prev.phone,
                qrCode: data.qrCode ?? prev.qrCode,
                expiresAt: data.qrExpiresAt ?? prev.expiresAt,
              }
            : prev,
        );
      } catch {
        // Error de red transitorio: se sigue intentando en el próximo ciclo.
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [dialogSid, dialogConnected, baseUrl, refresh]);

  function toDialog(data: WhatsappStatus): QrDialogState {
    return {
      sessionId: data.sessionId,
      connected: data.connected,
      status: data.status,
      phone: data.phone,
      qrCode: data.qrCode,
      expiresAt: data.qrExpiresAt,
    };
  }

  async function connect(): Promise<void> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${baseUrl}/sessions`, { method: 'POST' });
      if (!res.ok) {
        setError(await readError(res, 'No se pudo iniciar la sesión de WhatsApp.'));
        return;
      }
      const data = (await res.json()) as WhatsappStatus;
      setNowMs(Date.now());
      if (data.connected) {
        setNotice(data.phone ? `WhatsApp conectado con el número ${data.phone}.` : 'WhatsApp ya está conectado.');
        await refresh();
        return;
      }
      setDialog(toDialog(data));
      await loadSessions();
    } catch {
      setError('Sin conexión con el servidor.');
    } finally {
      setBusy(false);
    }
  }

  async function regenerate(): Promise<void> {
    const sid = dialog?.sessionId;
    if (!sid) {
      await connect();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${baseUrl}/sessions/${sid}/reconnect`, { method: 'POST' });
      if (!res.ok) {
        setError(await readError(res, 'No se pudo generar un nuevo código QR.'));
        return;
      }
      const data = (await res.json()) as WhatsappStatus;
      setNowMs(Date.now());
      if (data.connected) {
        setDialog(null);
        setNotice(data.phone ? `WhatsApp conectado con el número ${data.phone}.` : 'WhatsApp conectado.');
        await refresh();
        return;
      }
      setDialog(toDialog(data));
      await loadSessions();
    } catch {
      setError('Sin conexión con el servidor.');
    } finally {
      setBusy(false);
    }
  }

  async function logout(): Promise<void> {
    const sid = session?.id;
    if (!sid) return;
    if (!window.confirm('¿Desvincular WhatsApp de este negocio? Dejarán de enviarse avisos hasta reconectar.')) {
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${baseUrl}/sessions/${sid}/logout`, { method: 'POST' });
      if (!res.ok) {
        setError(await readError(res, 'No se pudo desvincular la sesión.'));
        return;
      }
      setNotice('Sesión de WhatsApp desvinculada.');
      await refresh();
    } catch {
      setError('Sin conexión con el servidor.');
    } finally {
      setBusy(false);
    }
  }

  async function removeSession(): Promise<void> {
    const sid = session?.id;
    if (!sid) return;
    if (
      !window.confirm(
        '¿Eliminar la sesión de WhatsApp de este negocio? Se cancelarán los mensajes pendientes y el teléfono quedará desvinculado.',
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${baseUrl}/sessions/${sid}`, { method: 'DELETE' });
      if (!res.ok) {
        setError(await readError(res, 'No se pudo eliminar la sesión.'));
        return;
      }
      setSession(null);
      setDialog(null);
      setNotice('Sesión de WhatsApp eliminada.');
      await refresh();
    } catch {
      setError('Sin conexión con el servidor.');
    } finally {
      setBusy(false);
    }
  }

  async function retryMessage(id: string): Promise<void> {
    setRetryingId(id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${baseUrl}/outbox/${id}/retry`, { method: 'POST' });
      if (!res.ok) {
        setError(await readError(res, 'No se pudo reintentar el mensaje.'));
        return;
      }
      setNotice('Mensaje reencolado para envío.');
      await loadOutbox();
    } catch {
      setError('Sin conexión con el servidor.');
    } finally {
      setRetryingId(null);
    }
  }

  async function sendTest(): Promise<void> {
    const sid = session?.id;
    if (!sid) {
      setError('Primero conecta WhatsApp.');
      return;
    }
    if (!testPhone.trim()) {
      setError('Escribe un número de teléfono para la prueba.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${baseUrl}/sessions/${sid}/test-message`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: testPhone.trim(), text: testText.trim() || undefined }),
      });
      if (!res.ok) {
        setError(await readError(res, 'No se pudo encolar el mensaje de prueba.'));
        return;
      }
      setNotice('Mensaje de prueba encolado. Revisa la bandeja de mensajes o el teléfono destino.');
      setTestPhone('');
      setTestText('');
      await loadOutbox();
    } catch {
      setError('Sin conexión con el servidor.');
    } finally {
      setBusy(false);
    }
  }

  const connected = session?.status === 'connected';
  const statusKey = session?.status ?? 'sin_sesion';
  const label = WA_SESSION_STATUS_LABEL[statusKey] ?? statusKey;
  const failed = outbox.filter((m) => m.status === 'failed' || m.status === 'dead');

  const expiresAtMs = dialog?.expiresAt ? new Date(dialog.expiresAt).getTime() : null;
  const remainingMs = expiresAtMs !== null && Number.isFinite(expiresAtMs) ? expiresAtMs - nowMs : null;
  const qrExpired = remainingMs !== null && remainingMs <= 0;

  return (
    <section className="panel-card">
      <div className="wa-card-head">
        <h2>WhatsApp</h2>
        <span className={connected ? 'pill pill-ok' : 'pill pill-warn'}>{label}</span>
      </div>

      {!loaded ? (
        <p className="field-hint">Cargando estado de WhatsApp…</p>
      ) : connected ? (
        <p>
          {session?.phoneE164 ? `Número conectado: ${session.phoneE164}` : 'Sesión conectada.'}
          {session?.connectedAt ? ` · desde ${formatDateTimeCl(session.connectedAt)}` : ''}
        </p>
      ) : session ? (
        <p>
          {statusKey === 'awaiting_qr'
            ? 'Hay un código QR pendiente de escanear. Ábrelo para vincular tu teléfono.'
            : 'La sesión no está conectada. Genera un código QR para vincular tu WhatsApp.'}
          {session.lastError ? ` Último error: ${session.lastError}` : ''}
        </p>
      ) : (
        <p>
          Conecta el WhatsApp del negocio para enviar avisos automáticos a tus clientes cuando cambie el estado de
          su pedido.
        </p>
      )}

      {notice ? (
        <p className="notice notice-ok" role="status">
          {notice}
        </p>
      ) : null}

      {canManage ? (
        <div className="wa-actions">
          {connected ? (
            <>
              <button className="button button-ghost" type="button" disabled={busy} onClick={() => void logout()}>
                Desvincular
              </button>
              <button
                className="button button-ghost"
                type="button"
                disabled={busy}
                onClick={() => setShowTest((v) => !v)}
              >
                {showTest ? 'Ocultar prueba' : 'Enviar mensaje de prueba'}
              </button>
            </>
          ) : (
            <button className="button button-primary" type="button" disabled={busy} onClick={() => void connect()}>
              {busy ? 'Generando QR…' : statusKey === 'awaiting_qr' ? 'Ver código QR' : 'Conectar WhatsApp'}
            </button>
          )}
          {!connected && session && isOwner ? (
            <button className="button button-ghost" type="button" disabled={busy} onClick={() => void removeSession()}>
              Eliminar sesión
            </button>
          ) : null}
        </div>
      ) : (
        <p className="field-hint">Solo dueño o administrador pueden conectar o desconectar WhatsApp.</p>
      )}

      {showTest && connected && canManage ? (
        <form
          className="wa-test-form"
          onSubmit={(event) => {
            event.preventDefault();
            void sendTest();
          }}
        >
          <div className="field">
            <label htmlFor={`wa-test-phone-${tenantId}`}>Número de prueba</label>
            <input
              id={`wa-test-phone-${tenantId}`}
              type="tel"
              inputMode="tel"
              placeholder="+56 9 1234 5678"
              value={testPhone}
              onChange={(event) => setTestPhone(event.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor={`wa-test-text-${tenantId}`}>Mensaje (opcional)</label>
            <input
              id={`wa-test-text-${tenantId}`}
              type="text"
              maxLength={1000}
              placeholder="Mensaje de prueba de Control de Pedidos"
              value={testText}
              onChange={(event) => setTestText(event.target.value)}
            />
          </div>
          <button className="button button-ghost" type="submit" disabled={busy}>
            {busy ? 'Encolando…' : 'Encolar mensaje de prueba'}
          </button>
        </form>
      ) : null}

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="wa-outbox">
        <h3>Bandeja de mensajes fallidos</h3>
        {failed.length === 0 ? (
          <p className="field-hint">No hay mensajes fallidos.</p>
        ) : (
          <ul className="wa-outbox-list">
            {failed.map((message) => (
              <li key={message.id} className="wa-outbox-item">
                <div className="wa-outbox-head">
                  <strong>{WA_EVENT_LABEL[message.event] ?? message.event}</strong>
                  <span className="pill pill-warn">
                    {WA_MESSAGE_STATUS_LABEL[message.status] ?? message.status}
                  </span>
                </div>
                <p className="field-hint">
                  {message.orderId ? `Pedido ${message.orderId} · ` : ''}
                  Intento {message.attempts}/{message.maxAttempts} · {formatDateTimeCl(message.createdAt)}
                </p>
                {message.lastError ? (
                  <p className="form-error" role="alert">
                    {message.lastError}
                  </p>
                ) : null}
                {canManage ? (
                  <button
                    className="button button-ghost"
                    type="button"
                    disabled={retryingId === message.id}
                    onClick={() => void retryMessage(message.id)}
                  >
                    {retryingId === message.id ? 'Reintentando…' : 'Reintentar'}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="wa-terms field-hint">
        Esta integración usa una conexión no oficial de WhatsApp (OpenWA), por lo que existe riesgo de bloqueo del
        número. Al conectarlo aceptas los{' '}
        <a href="/terminos" target="_blank" rel="noreferrer">
          términos del servicio
        </a>
        .
      </p>

      {dialog ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={() => {
            if (!busy) setDialog(null);
          }}
        >
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="wa-qr-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="modal-head">
              <h2 id="wa-qr-title">Vincular WhatsApp</h2>
              <button
                type="button"
                className="modal-close"
                aria-label="Cerrar"
                disabled={busy}
                onClick={() => setDialog(null)}
              >
                ×
              </button>
            </header>
            <ol className="wa-qr-steps">
              <li>Abre WhatsApp en el teléfono del negocio.</li>
              <li>Ve a Ajustes → Dispositivos vinculados → Vincular dispositivo.</li>
              <li>Escanea el código de abajo. No cierres esta ventana.</li>
            </ol>
            {dialog.qrCode ? (
              <div className="qr-box">
                {/* El QR llega como data:image/png;base64 desde OpenWA */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={dialog.qrCode}
                  alt="Código QR para vincular WhatsApp"
                  width={220}
                  height={220}
                  style={qrExpired ? { opacity: 0.25, filter: 'grayscale(1)' } : undefined}
                />
                {remainingMs !== null ? (
                  qrExpired ? (
                    <p className="form-error" role="status">
                      El código QR venció. Genera uno nuevo.
                    </p>
                  ) : (
                    <p className="field-hint" role="status">
                      El código vence en {formatRemaining(remainingMs)}
                    </p>
                  )
                ) : (
                  <p className="field-hint">Se actualiza automáticamente al escanear.</p>
                )}
              </div>
            ) : (
              <p className="field-hint">Generando código QR… se actualizará automáticamente.</p>
            )}
            {dialog.status === 'creating' ? (
              <p className="field-hint">Iniciando sesión en WhatsApp…</p>
            ) : null}
            {error ? (
              <p className="form-error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="form-row modal-actions">
              <button
                className="button button-primary"
                type="button"
                disabled={busy}
                onClick={() => void regenerate()}
              >
                {busy ? 'Generando…' : 'Generar nuevo QR'}
              </button>
              <button className="button button-ghost" type="button" disabled={busy} onClick={() => setDialog(null)}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

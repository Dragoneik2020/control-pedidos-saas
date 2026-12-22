'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

export interface TemplateItem {
  event: string;
  body: string;
  enabled: boolean;
  custom: boolean;
}

const VARIABLES = ['{cliente}', '{id}', '{producto}', '{cantidad}', '{total}', '{entrega}'];

function TemplateRow({ tenantId, template }: { tenantId: string; template: TemplateItem }) {
  const router = useRouter();
  const [body, setBody] = useState(template.body);
  const [enabled, setEnabled] = useState(template.enabled);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const url = `/api/v1/tenants/${tenantId}/whatsapp/templates/${encodeURIComponent(template.event)}`;

  async function save(): Promise<void> {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body, enabled }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        setError(typeof data.message === 'string' ? data.message : 'No se pudo guardar.');
        return;
      }
      setMessage('Guardado ✓');
      router.refresh();
    } catch {
      setError('Sin conexión con el servidor.');
    } finally {
      setBusy(false);
    }
  }

  async function reset(): Promise<void> {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(url, { method: 'DELETE' });
      if (!res.ok) {
        setError('No se pudo restaurar.');
        return;
      }
      const data = (await res.json()) as TemplateItem;
      setBody(data.body);
      setEnabled(data.enabled);
      setMessage('Restaurado ✓');
      router.refresh();
    } catch {
      setError('Sin conexión con el servidor.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="template-row">
      <header>
        <h3>{template.event === 'nuevo' ? 'Pedido nuevo' : template.event}</h3>
        <span className={template.custom ? 'pill pill-ok' : 'pill'}>
          {template.custom ? 'Personalizada' : 'Por defecto'}
        </span>
      </header>
      <textarea
        rows={4}
        value={body}
        maxLength={2000}
        disabled={busy}
        aria-label={`Mensaje para ${template.event}`}
        onChange={(e) => setBody(e.target.value)}
      />
      <div className="template-actions">
        <label className="checkbox">
          <input
            type="checkbox"
            checked={enabled}
            disabled={busy}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          Enviar este mensaje
        </label>
        <button className="button button-primary" type="button" disabled={busy} onClick={() => void save()}>
          {busy ? 'Guardando…' : 'Guardar'}
        </button>
        <button className="button button-ghost" type="button" disabled={busy} onClick={() => void reset()}>
          Restaurar
        </button>
        {message ? <span className="field-hint">{message}</span> : null}
        {error ? (
          <span className="form-error" role="alert">
            {error}
          </span>
        ) : null}
      </div>
    </div>
  );
}

export default function WhatsappTemplatesCard({
  tenantId,
  templates,
}: {
  tenantId: string;
  templates: TemplateItem[];
}) {
  return (
    <section className="panel-card panel-wide">
      <h2>Mensajes de WhatsApp</h2>
      <p className="field-hint">Variables disponibles: {VARIABLES.join(' ')}</p>
      {templates.map((template) => (
        <TemplateRow key={template.event} tenantId={tenantId} template={template} />
      ))}
    </section>
  );
}

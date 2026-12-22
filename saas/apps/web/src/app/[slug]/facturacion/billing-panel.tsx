'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { formatClp } from '../../../lib/format';

export interface BillingPlan {
  id: string;
  code: string;
  name: string;
  priceClp: number;
  maxOrdersMonth: number | null;
  maxStaff: number;
  maxWaSessions: number;
  maxWaMessagesMonth: number | null;
}

export interface BillingSubscription {
  id: string;
  planCode: string;
  planName: string;
  status: string;
  provider: string;
  providerSubscriptionId: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

export interface BillingData {
  ok: true;
  plan: BillingPlan;
  subscription: BillingSubscription | null;
  usage: { period: string; ordersCreated: number; waMessagesSent: number };
  plans: BillingPlan[];
}

const STATUS_LABEL: Record<string, { text: string; tone: string }> = {
  trialing: { text: 'En prueba', tone: 'pill-warn' },
  active: { text: 'Activo', tone: 'pill-ok' },
  past_due: { text: 'Pago pendiente', tone: 'pill-warn' },
  canceled: { text: 'Cancelado', tone: 'pill-alta' },
  unpaid: { text: 'Sin pagar', tone: 'pill-alta' },
};

function formatDate(value: string | null): string {
  if (!value) return 'Sin fecha';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Sin fecha';
  return new Intl.DateTimeFormat('es-CL', { dateStyle: 'long' }).format(date);
}

function limitText(value: number | null): string {
  return value === null ? 'Ilimitado' : String(value);
}

function UsageBar({ used, limit }: { used: number; limit: number | null }) {
  const pct = limit === null ? 0 : Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
  return (
    <span className="usage-bar" aria-hidden="true">
      <span className={pct >= 90 ? 'usage-fill usage-fill-alta' : 'usage-fill'} style={{ width: `${pct}%` }} />
    </span>
  );
}

export default function BillingPanel({
  tenantId,
  initial,
  canPay,
}: {
  tenantId: string;
  initial: BillingData;
  canPay: boolean;
}) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [payUrl, setPayUrl] = useState<string | null>(null);

  const sub = data.subscription;
  const status = sub ? (STATUS_LABEL[sub.status] ?? { text: sub.status, tone: '' }) : null;

  async function post(path: string, body?: unknown, key?: string): Promise<Record<string, unknown> | null> {
    setBusy(key ?? path);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/tenants/${tenantId}/billing${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!res.ok) {
        const msg = typeof payload?.message === 'string' ? payload.message : `La solicitud falló (${res.status}).`;
        setNotice({ ok: false, text: msg });
        return null;
      }
      return payload;
    } catch {
      setNotice({ ok: false, text: 'No se pudo conectar con el servidor.' });
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function checkout(planId: string): Promise<void> {
    const result = await post('/checkout', { planId }, planId);
    if (!result) return;
    if (typeof result.error === 'string' && result.error) {
      setNotice({ ok: false, text: result.error });
      return;
    }
    if (typeof result.initPoint === 'string' && result.initPoint) {
      setPayUrl(result.initPoint);
      setNotice({ ok: true, text: 'Preferencia de pago creada. Puedes continuar el pago en Mercado Pago.' });
    } else {
      setNotice({
        ok: true,
        text: 'Suscripción registrada en modo de prueba (Mercado Pago no está configurado en el servidor).',
      });
    }
    const refreshed = await fetch(`/api/v1/tenants/${tenantId}/billing`).then((r) => (r.ok ? r.json() : null));
    if (refreshed) setData(refreshed as BillingData);
    router.refresh();
  }

  async function openPortal(): Promise<void> {
    const result = await post('/portal', undefined, 'portal');
    if (!result) return;
    const url = typeof result.url === 'string' ? result.url : null;
    if (url) window.open(url, '_blank', 'noopener');
    else setNotice({ ok: false, text: 'El proveedor no devolvió un enlace de portal.' });
  }

  return (
    <>
      {notice ? (
        <p className={notice.ok ? 'notice notice-ok' : 'notice notice-error'} role="status">
          {notice.text}
          {payUrl ? (
            <>
              {' '}
              <a href={payUrl} target="_blank" rel="noreferrer">
                Ir a pagar
              </a>
            </>
          ) : null}
        </p>
      ) : null}

      <div className="panel-grid">
        <section className="panel-card">
          <h2>Tu plan</h2>
          <span className="pill">{data.plan.name}</span>
          <p>{data.plan.priceClp > 0 ? `${formatClp(data.plan.priceClp)} al mes` : 'Sin costo mensual'}</p>
          <ul className="data-list">
            <li>
              <span>Pedidos por mes</span>
              <strong>{limitText(data.plan.maxOrdersMonth)}</strong>
            </li>
            <li>
              <span>Miembros</span>
              <strong>{data.plan.maxStaff}</strong>
            </li>
            <li>
              <span>Sesiones de WhatsApp</span>
              <strong>{data.plan.maxWaSessions}</strong>
            </li>
            <li>
              <span>Mensajes por mes</span>
              <strong>{limitText(data.plan.maxWaMessagesMonth)}</strong>
            </li>
          </ul>
        </section>

        <section className="panel-card">
          <h2>Suscripción</h2>
          {sub && status ? (
            <>
              <span className={`pill ${status.tone}`}>{status.text}</span>
              <ul className="data-list">
                <li>
                  <span>Plan contratado</span>
                  <strong>{sub.planName || sub.planCode || data.plan.name}</strong>
                </li>
                <li>
                  <span>Periodo actual</span>
                  <strong>
                    {formatDate(sub.currentPeriodStart)} – {formatDate(sub.currentPeriodEnd)}
                  </strong>
                </li>
                <li>
                  <span>Proveedor</span>
                  <strong>{sub.provider === 'mercadopago' ? 'Mercado Pago' : sub.provider}</strong>
                </li>
                {sub.cancelAtPeriodEnd ? (
                  <li>
                    <span>Cancelación</span>
                    <strong>Al final del periodo</strong>
                  </li>
                ) : null}
              </ul>
              <button className="button button-ghost" type="button" onClick={openPortal} disabled={busy !== null}>
                {busy === 'portal' ? 'Abriendo…' : 'Abrir portal de pagos'}
              </button>
            </>
          ) : (
            <>
              <span className="pill pill-warn">Sin suscripción</span>
              <p>Elige un plan de la lista para activar tu suscripción.</p>
              <button className="button button-ghost" type="button" onClick={openPortal} disabled={busy !== null}>
                {busy === 'portal' ? 'Abriendo…' : 'Abrir portal de pagos'}
              </button>
            </>
          )}
        </section>

        <section className="panel-card">
          <h2>Uso del mes ({data.usage.period})</h2>
          <div className="usage-list">
            <div className="usage-item">
              <div className="usage-head">
                <span>Pedidos</span>
                <strong>
                  {data.usage.ordersCreated} / {limitText(data.plan.maxOrdersMonth)}
                </strong>
              </div>
              <UsageBar used={data.usage.ordersCreated} limit={data.plan.maxOrdersMonth} />
            </div>
            <div className="usage-item">
              <div className="usage-head">
                <span>Mensajes de WhatsApp</span>
                <strong>
                  {data.usage.waMessagesSent} / {limitText(data.plan.maxWaMessagesMonth)}
                </strong>
              </div>
              <UsageBar used={data.usage.waMessagesSent} limit={data.plan.maxWaMessagesMonth} />
            </div>
          </div>
        </section>

        <section className="panel-card panel-card-wide">
          <h2>Planes disponibles</h2>
          {canPay ? (
            <>
              <p>Elige el plan que necesitas. El cobro se hace con la pasarela de pagos.</p>
              <div className="plan-grid">
                {data.plans
                  .filter((p) => p.code !== 'trial')
                  .map((plan) => {
                    const current = plan.id === data.plan.id;
                    return (
                      <article key={plan.id} className={current ? 'plan-card plan-card-active' : 'plan-card'}>
                        <header>
                          <h3>{plan.name}</h3>
                          {current ? <span className="pill pill-ok">Actual</span> : null}
                        </header>
                        <p className="plan-price">
                          {plan.priceClp > 0 ? `${formatClp(plan.priceClp)} / mes` : 'Sin costo'}
                        </p>
                        <ul className="data-list">
                          <li>
                            <span>Pedidos</span>
                            <strong>{limitText(plan.maxOrdersMonth)}</strong>
                          </li>
                          <li>
                            <span>Miembros</span>
                            <strong>{plan.maxStaff}</strong>
                          </li>
                          <li>
                            <span>WhatsApp</span>
                            <strong>{plan.maxWaSessions} sesión(es)</strong>
                          </li>
                        </ul>
                        <button
                          className="button button-primary"
                          type="button"
                          disabled={busy !== null || current}
                          onClick={() => checkout(plan.id)}
                        >
                          {busy === plan.id ? 'Procesando…' : current ? 'Plan actual' : 'Elegir plan'}
                        </button>
                      </article>
                    );
                  })}
              </div>
            </>
          ) : (
            <p>Solo el dueño del negocio puede contratar o cambiar planes.</p>
          )}
        </section>
      </div>
    </>
  );
}

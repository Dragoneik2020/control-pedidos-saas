'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';

export interface KpiMetrics {
  tenants: { total: number; byStatus: Record<string, number> };
  users: number;
  memberships: number;
  pendingInvitations: number;
  whatsappConnected: number;
  driveConnected: number;
  sheets: number;
  ordersIndexed: number;
  monthlyRevenueClp: number;
}

export interface KpiDetails {
  tenants: Array<{
    id: string;
    name: string;
    slug: string;
    status: string;
    planName: string;
    createdAt: string;
  }>;
  users: Array<{
    id: string;
    name: string | null;
    email: string;
    platformRole: string | null;
    createdAt: string;
    lastLoginAt: string | null;
  }>;
  memberships: Array<{
    tenantName: string;
    tenantSlug: string;
    userName: string | null;
    userEmail: string;
    role: string;
  }>;
  invitations: Array<{
    id: string;
    email: string;
    tenantName: string;
    tenantSlug: string;
    role: string;
    expiresAt: string;
  }>;
  drive: Array<{
    tenantName: string;
    tenantSlug: string;
    googleEmail: string | null;
    status: string;
    connectedAt: string;
  }>;
  whatsapp: Array<{
    tenantName: string;
    tenantSlug: string;
    status: string;
    phoneE164: string | null;
    connectedAt: string | null;
  }>;
  sheets: Array<{
    tenantName: string;
    tenantSlug: string;
    spreadsheetId: string;
    spreadsheetTitle: string | null;
    status: string;
    installedAt: string;
  }>;
  subscriptions: Array<{
    tenantName: string;
    tenantSlug: string;
    planName: string;
    priceClp: number;
    status: string;
    currentPeriodEnd: string | null;
  }>;
}

type KpiKey =
  | 'negocios'
  | 'prueba'
  | 'suspendidos'
  | 'usuarios'
  | 'membresias'
  | 'invitaciones'
  | 'drive'
  | 'whatsapp'
  | 'hojas'
  | 'ingreso';

const STATUS_LABEL: Record<string, string> = {
  trial: 'Prueba',
  active: 'Activo',
  past_due: 'Pago pendiente',
  suspended: 'Suspendido',
  canceled: 'Cancelado',
};

const ROLE_LABEL: Record<string, string> = {
  owner: 'Dueño',
  admin: 'Administrador',
  operator: 'Operador',
};

function clp(value: number): string {
  return new Intl.NumberFormat('es-CL', {
    style: 'currency',
    currency: 'CLP',
    maximumFractionDigits: 0,
  }).format(value);
}

function fmtDate(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('es-CL', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}

function DetailRow({
  title,
  subtitle,
  meta,
  badge,
}: {
  title: string;
  subtitle?: string | null;
  meta?: string;
  badge?: string;
}) {
  return (
    <li className="kpi-detail-row">
      <span className="kpi-detail-main">
        <strong>{title}</strong>
        {subtitle ? <span className="kpi-detail-sub">{subtitle}</span> : null}
      </span>
      <span className="kpi-detail-side">
        {meta ? <span className="kpi-detail-meta">{meta}</span> : null}
        {badge ? <span className="pill">{badge}</span> : null}
      </span>
    </li>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="kpi-detail-empty">{text}</p>;
}

export default function KpiGrid({
  metrics,
  details,
}: {
  metrics: KpiMetrics;
  details: KpiDetails;
}) {
  const [open, setOpen] = useState<KpiKey | null>(null);
  const status = metrics.tenants.byStatus;

  const cards: Array<{ key: KpiKey; value: string; label: string }> = [
    { key: 'negocios', value: String(metrics.tenants.total), label: 'Negocios' },
    { key: 'prueba', value: String(status.trial ?? 0), label: 'En prueba' },
    { key: 'suspendidos', value: String(status.suspended ?? 0), label: 'Suspendidos' },
    { key: 'usuarios', value: String(metrics.users), label: 'Usuarios' },
    { key: 'membresias', value: String(metrics.memberships), label: 'Membresías' },
    { key: 'invitaciones', value: String(metrics.pendingInvitations), label: 'Invitaciones' },
    { key: 'drive', value: String(metrics.driveConnected), label: 'Drive conectado' },
    { key: 'whatsapp', value: String(metrics.whatsappConnected), label: 'WhatsApp conectado' },
    { key: 'hojas', value: String(metrics.sheets), label: 'Hojas creadas' },
    { key: 'ingreso', value: clp(metrics.monthlyRevenueClp), label: 'Ingreso mensual' },
  ];

  function renderDetail(key: KpiKey): { title: string; href?: string; hrefLabel?: string; body: ReactNode } {
    switch (key) {
      case 'negocios': {
        return {
          title: 'Negocios registrados',
          href: '#negocios',
          hrefLabel: 'Ir a Negocios',
          body:
            details.tenants.length === 0 ? (
              <Empty text="Todavía no hay negocios registrados." />
            ) : (
              <ul className="kpi-detail-list">
                {details.tenants.map((t) => (
                  <DetailRow
                    key={t.id}
                    title={t.name}
                    subtitle={`/${t.slug} · ${t.planName}`}
                    meta={`Creado ${fmtDate(t.createdAt)}`}
                    badge={STATUS_LABEL[t.status] ?? t.status}
                  />
                ))}
              </ul>
            ),
        };
      }
      case 'prueba': {
        const rows = details.tenants.filter((t) => t.status === 'trial');
        return {
          title: 'Negocios en prueba',
          href: '#negocios',
          hrefLabel: 'Ir a Negocios',
          body:
            rows.length === 0 ? (
              <Empty text="No hay negocios en período de prueba." />
            ) : (
              <ul className="kpi-detail-list">
                {rows.map((t) => (
                  <DetailRow
                    key={t.id}
                    title={t.name}
                    subtitle={`/${t.slug} · ${t.planName}`}
                    meta={`Creado ${fmtDate(t.createdAt)}`}
                  />
                ))}
              </ul>
            ),
        };
      }
      case 'suspendidos': {
        const rows = details.tenants.filter((t) => t.status === 'suspended');
        return {
          title: 'Negocios suspendidos',
          href: '#negocios',
          hrefLabel: 'Ir a Negocios',
          body:
            rows.length === 0 ? (
              <Empty text="Ningún negocio está suspendido." />
            ) : (
              <ul className="kpi-detail-list">
                {rows.map((t) => (
                  <DetailRow
                    key={t.id}
                    title={t.name}
                    subtitle={`/${t.slug} · ${t.planName}`}
                    meta={`Creado ${fmtDate(t.createdAt)}`}
                  />
                ))}
              </ul>
            ),
        };
      }
      case 'usuarios': {
        return {
          title: 'Usuarios',
          body:
            details.users.length === 0 ? (
              <Empty text="Todavía no hay usuarios." />
            ) : (
              <ul className="kpi-detail-list">
                {details.users.map((u) => (
                  <DetailRow
                    key={u.id}
                    title={u.name ?? u.email}
                    subtitle={u.name ? u.email : null}
                    meta={`Último ingreso ${fmtDate(u.lastLoginAt)}`}
                    badge={u.platformRole ? `Plataforma · ${u.platformRole}` : undefined}
                  />
                ))}
              </ul>
            ),
        };
      }
      case 'membresias': {
        return {
          title: 'Membresías activas',
          body:
            details.memberships.length === 0 ? (
              <Empty text="No hay membresías activas." />
            ) : (
              <ul className="kpi-detail-list">
                {details.memberships.map((m, i) => (
                  <DetailRow
                    key={`${m.tenantSlug}-${m.userEmail}-${i}`}
                    title={m.userName ?? m.userEmail}
                    subtitle={`${m.userEmail} · ${m.tenantName}`}
                    badge={ROLE_LABEL[m.role] ?? m.role}
                  />
                ))}
              </ul>
            ),
        };
      }
      case 'invitaciones': {
        return {
          title: 'Invitaciones pendientes',
          body:
            details.invitations.length === 0 ? (
              <Empty text="No hay invitaciones pendientes." />
            ) : (
              <ul className="kpi-detail-list">
                {details.invitations.map((inv) => (
                  <DetailRow
                    key={inv.id}
                    title={inv.email}
                    subtitle={`${inv.tenantName} · ${ROLE_LABEL[inv.role] ?? inv.role}`}
                    meta={`Expira ${fmtDate(inv.expiresAt)}`}
                  />
                ))}
              </ul>
            ),
        };
      }
      case 'drive': {
        return {
          title: 'Cuentas de Drive conectadas',
          body:
            details.drive.length === 0 ? (
              <Empty text="Ningún negocio tiene Drive conectado." />
            ) : (
              <ul className="kpi-detail-list">
                {details.drive.map((g) => (
                  <DetailRow
                    key={g.tenantSlug}
                    title={g.tenantName}
                    subtitle={g.googleEmail ?? `/${g.tenantSlug}`}
                    meta={`Conectado ${fmtDate(g.connectedAt)}`}
                  />
                ))}
              </ul>
            ),
        };
      }
      case 'whatsapp': {
        return {
          title: 'Sesiones de WhatsApp conectadas',
          body:
            details.whatsapp.length === 0 ? (
              <Empty text="Ningún negocio tiene WhatsApp conectado." />
            ) : (
              <ul className="kpi-detail-list">
                {details.whatsapp.map((w) => (
                  <DetailRow
                    key={w.tenantSlug}
                    title={w.tenantName}
                    subtitle={w.phoneE164 ?? `/${w.tenantSlug}`}
                    meta={w.connectedAt ? `Conectado ${fmtDate(w.connectedAt)}` : undefined}
                  />
                ))}
              </ul>
            ),
        };
      }
      case 'hojas': {
        return {
          title: 'Hojas creadas',
          body:
            details.sheets.length === 0 ? (
              <Empty text="Todavía no se ha creado ninguna hoja." />
            ) : (
              <ul className="kpi-detail-list">
                {details.sheets.map((s) => (
                  <DetailRow
                    key={`${s.tenantSlug}-${s.spreadsheetId}`}
                    title={s.spreadsheetTitle ?? s.tenantName}
                    subtitle={`${s.tenantName} · ${s.spreadsheetId}`}
                    meta={`Instalada ${fmtDate(s.installedAt)}`}
                    badge={s.status === 'ok' ? 'OK' : s.status}
                  />
                ))}
              </ul>
            ),
        };
      }
      case 'ingreso': {
        return {
          title: 'Ingreso mensual recurrente',
          href: '#planes',
          hrefLabel: 'Ver planes',
          body:
            details.subscriptions.length === 0 ? (
              <Empty text="No hay suscripciones activas; los negocios están en plan Prueba ($0)." />
            ) : (
              <ul className="kpi-detail-list">
                {details.subscriptions.map((s, i) => (
                  <DetailRow
                    key={`${s.tenantSlug}-${i}`}
                    title={`${s.tenantName} · ${s.planName}`}
                    subtitle={s.currentPeriodEnd ? `Renueva ${fmtDate(s.currentPeriodEnd)}` : undefined}
                    meta={`${clp(s.priceClp)}/mes`}
                  />
                ))}
              </ul>
            ),
        };
      }
    }
  }

  const active = open ? renderDetail(open) : null;
  const activeCard = open ? cards.find((c) => c.key === open) : null;

  return (
    <>
      <div className="kpi-grid" role="group" aria-label="Métricas de la plataforma">
        {cards.map((card) => {
          const expanded = open === card.key;
          return (
            <button
              key={card.key}
              type="button"
              className={expanded ? 'kpi kpi-button kpi-button-active' : 'kpi kpi-button'}
              aria-expanded={expanded}
              aria-controls="kpi-detail"
              onClick={() => setOpen(expanded ? null : card.key)}
            >
              <span className="kpi-value">{card.value}</span>
              <span className="kpi-label">{card.label}</span>
            </button>
          );
        })}
      </div>

      {active && activeCard ? (
        <section id="kpi-detail" className="kpi-detail" aria-live="polite">
          <div className="kpi-detail-head">
            <h3>
              {active.title} <span className="kpi-detail-count">{activeCard.value}</span>
            </h3>
            <div className="kpi-detail-actions">
              {active.href ? (
                <a className="button button-ghost" href={active.href} onClick={() => setOpen(null)}>
                  {active.hrefLabel}
                </a>
              ) : null}
              <button className="button button-ghost" type="button" onClick={() => setOpen(null)}>
                Cerrar
              </button>
            </div>
          </div>
          {active.body}
        </section>
      ) : null}
    </>
  );
}

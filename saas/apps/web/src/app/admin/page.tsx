import { apiGet, formatClp } from '../../lib/api';
import KpiGrid, { type KpiDetails, type KpiMetrics } from './kpi-grid';
import TenantStatusButton from './tenant-status-button';

interface PlatformTenant {
  id: string;
  slug: string;
  name: string;
  status: string;
  plan: { code: string; name: string };
  members: number;
  driveConnected: boolean;
  waStatus: string | null;
  createdAt: string;
}

interface PlanItem {
  id: string;
  code: string;
  name: string;
  priceClp: number;
  maxOrdersMonth: number | null;
  maxStaff: number;
  active: boolean;
}

const STATUS_LABEL: Record<string, string> = {
  trial: 'Prueba',
  active: 'Activo',
  past_due: 'Pago pendiente',
  suspended: 'Suspendido',
  canceled: 'Cancelado',
};

export default async function AdminPage() {
  const [metricsRes, tenantsRes, plansRes, detailsRes] = await Promise.all([
    apiGet<KpiMetrics>('/api/v1/platform/metrics'),
    apiGet<PlatformTenant[]>('/api/v1/platform/tenants'),
    apiGet<PlanItem[]>('/api/v1/platform/plans'),
    apiGet<KpiDetails>('/api/v1/platform/details'),
  ]);

  if (!metricsRes.ok || !metricsRes.data) {
    return (
      <section className="panel-card panel-wide">
        <h2>Resumen</h2>
        <p>No se pudieron cargar las métricas. ¿Tienes rol de plataforma en esta cuenta?</p>
      </section>
    );
  }

  const metrics = metricsRes.data;
  const tenants = tenantsRes.data ?? [];
  const plans = plansRes.data ?? [];
  const details: KpiDetails = detailsRes.data ?? {
    tenants: [],
    users: [],
    memberships: [],
    invitations: [],
    drive: [],
    whatsapp: [],
    sheets: [],
    subscriptions: [],
  };

  return (
    <>
      <section id="resumen">
        <h2 className="admin-section-title">Resumen</h2>
        <p className="admin-hint">Pulsa una tarjeta para ver el detalle de esa métrica.</p>
        <KpiGrid metrics={metrics} details={details} />
      </section>

      <section id="negocios">
        <h2 className="admin-section-title">Negocios ({tenants.length})</h2>
        {tenants.length === 0 ? (
          <section className="panel-card panel-wide">
            <p>Sin negocios registrados todavía.</p>
          </section>
        ) : (
          <div className="admin-list">
            {tenants.map((tenant) => (
              <article key={tenant.id} className="admin-row">
                <div className="admin-cell admin-cell-main">
                  <strong>{tenant.name}</strong>
                  <span className="team-email">/{tenant.slug}</span>
                </div>
                <div className="admin-cell">
                  <span className="pill">{tenant.plan.name}</span>
                </div>
                <div className="admin-cell">
                  <span className={tenant.status === 'suspended' ? 'pill pill-alta' : 'pill'}>
                    {STATUS_LABEL[tenant.status] ?? tenant.status}
                  </span>
                </div>
                <div className="admin-cell">
                  <span className="admin-meta">{tenant.members} miembro(s)</span>
                </div>
                <div className="admin-cell admin-cell-conn">
                  <span className={tenant.driveConnected ? 'pill pill-ok' : 'pill pill-warn'}>
                    Drive {tenant.driveConnected ? '✓' : '—'}
                  </span>
                  <span className={tenant.waStatus === 'connected' ? 'pill pill-ok' : 'pill pill-warn'}>
                    WA {tenant.waStatus === 'connected' ? '✓' : '—'}
                  </span>
                </div>
                <div className="admin-cell admin-cell-action">
                  <TenantStatusButton tenantId={tenant.id} status={tenant.status} />
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section id="planes">
        <h2 className="admin-section-title">Planes</h2>
        <div className="admin-list">
          {plans.map((plan) => (
            <article key={plan.id} className="admin-row admin-row-plan">
              <div className="admin-cell admin-cell-main">
                <strong>{plan.name}</strong>
                <span className="team-email">{plan.code}</span>
              </div>
              <div className="admin-cell">
                <strong>{formatClp(plan.priceClp)}</strong>/mes
              </div>
              <div className="admin-cell">
                <span className="admin-meta">
                  {plan.maxOrdersMonth === null ? 'Pedidos ilimitados' : `${plan.maxOrdersMonth} pedidos/mes`} ·{' '}
                  {plan.maxStaff} usuarios
                </span>
              </div>
              <div className="admin-cell">
                <span className={plan.active ? 'pill pill-ok' : 'pill'}>
                  {plan.active ? 'Activo' : 'Inactivo'}
                </span>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section id="auditoria">
        <h2 className="admin-section-title">Auditoría</h2>
        <section className="panel-card panel-wide">
          <p>
            Las acciones de plataforma (cambio de estado de negocios, impersonaciones) se registran en
            <code> audit_log</code>. La vista con filtros llega en la siguiente entrega.
          </p>
        </section>
      </section>
    </>
  );
}

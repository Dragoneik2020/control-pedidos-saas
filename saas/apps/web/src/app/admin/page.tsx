import { apiGet, formatClp } from '../../lib/api';
import AuditLog from './audit-log';
import KpiGrid, { type KpiDetails, type KpiMetrics } from './kpi-grid';
import TenantCard, { type PlanOption } from './tenant-card';

interface PlatformTenant {
  id: string;
  slug: string;
  name: string;
  status: string;
  planId: string;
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

export default async function AdminPage() {
  const [metricsRes, tenantsRes, plansRes, detailsRes, meRes] = await Promise.all([
    apiGet<KpiMetrics>('/api/v1/platform/metrics'),
    apiGet<PlatformTenant[]>('/api/v1/platform/tenants'),
    apiGet<PlanItem[]>('/api/v1/platform/plans'),
    apiGet<KpiDetails>('/api/v1/platform/details'),
    apiGet<{ platformRole: string | null }>('/api/v1/auth/me'),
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
  const canImpersonate = meRes.data?.platformRole === 'admin';
  const details: KpiDetails = detailsRes.data ?? {
    tenants: [],
    users: [],
    memberships: [],
    invitations: [],
    drive: [],
    whatsapp: [],
    sheets: [],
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
              <TenantCard
                key={tenant.id}
                tenant={tenant}
                canImpersonate={canImpersonate}
                plans={plans.map(
                  (p): PlanOption => ({
                    id: p.id,
                    name: p.name,
                    code: p.code,
                    priceClp: p.priceClp,
                    active: p.active,
                  }),
                )}
              />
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
        <p className="admin-hint">
          Acciones de plataforma y de los negocios registradas en <code>audit_log</code>. Filtra por negocio, acción,
          actor o rango de fechas.
        </p>
        <AuditLog tenants={tenants.map((t) => ({ id: t.id, name: t.name, slug: t.slug }))} />
      </section>
    </>
  );
}

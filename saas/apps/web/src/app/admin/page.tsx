import { apiGet } from '../../lib/api';
import AuditLog from './audit-log';
import KpiGrid, { type KpiDetails, type KpiMetrics } from './kpi-grid';
import PlanManager, { type PlanItem } from './plan-manager';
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
  const isPlatformAdmin = meRes.data?.platformRole === 'admin';
  const canImpersonate = isPlatformAdmin;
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
      <section id="resumen" className="admin-section">
        <h2 className="admin-section-title">Resumen</h2>
        <p className="admin-hint">Pulsa una tarjeta para ver el detalle de esa métrica.</p>
        <KpiGrid metrics={metrics} details={details} />
      </section>

      <section id="negocios" className="admin-section">
        <h2 className="admin-section-title">
          Negocios <span className="admin-section-count">{tenants.length}</span>
        </h2>
        <p className="admin-hint">
          Edita nombre, enlace y plan de cada negocio; entra como negocio o cambia su estado.
        </p>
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

      <section id="planes" className="admin-section">
        <h2 className="admin-section-title">Planes</h2>
        <p className="admin-hint">
          Crea y edita los planes del SaaS. Un plan en uso no se puede eliminar: desactívalo.
        </p>
        <PlanManager plans={plans} canManage={isPlatformAdmin} />
      </section>

      <section id="auditoria" className="admin-section">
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

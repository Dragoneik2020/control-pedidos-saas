'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

export interface TenantCardTenant {
  id: string;
  slug: string;
  name: string;
  status: string;
  planId: string;
  plan: { code: string; name: string };
  members: number;
  driveConnected: boolean;
  waStatus: string | null;
}

export interface PlanOption {
  id: string;
  name: string;
  code: string;
  priceClp: number;
  active: boolean;
}

const STATUS_LABEL: Record<string, string> = {
  trial: 'Prueba',
  active: 'Activo',
  past_due: 'Pago pendiente',
  suspended: 'Suspendido',
  canceled: 'Cancelado',
};

function clp(value: number): string {
  return new Intl.NumberFormat('es-CL', {
    style: 'currency',
    currency: 'CLP',
    maximumFractionDigits: 0,
  }).format(value);
}

export default function TenantCard({
  tenant,
  plans,
  canImpersonate,
}: {
  tenant: TenantCardTenant;
  plans: PlanOption[];
  canImpersonate: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [impersonating, setImpersonating] = useState(false);
  const [reason, setReason] = useState('');
  const [impersonateBusy, setImpersonateBusy] = useState(false);
  const [name, setName] = useState(tenant.name);
  const [slug, setSlug] = useState(tenant.slug);
  const [planId, setPlanId] = useState(tenant.planId);
  const [busy, setBusy] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const suspended = tenant.status === 'suspended';

  function openEdit(): void {
    setName(tenant.name);
    setSlug(tenant.slug);
    setPlanId(tenant.planId);
    setError(null);
    setImpersonating(false);
    setEditing((v) => !v);
  }

  function openImpersonate(): void {
    setReason('');
    setError(null);
    setEditing(false);
    setImpersonating((v) => !v);
  }

  async function startImpersonation(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setImpersonateBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/platform/tenants/${tenant.id}/impersonate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string | string[] };
        const message = Array.isArray(data.message) ? data.message.join(' ') : data.message;
        setError(typeof message === 'string' ? message : `Error HTTP ${res.status}`);
        return;
      }
      window.location.href = `/${tenant.slug}`;
    } catch {
      setError('Sin conexión con el servidor.');
    } finally {
      setImpersonateBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/platform/tenants/${tenant.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, slug, planId }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string | string[] };
        const message = Array.isArray(data.message) ? data.message.join(' ') : data.message;
        setError(typeof message === 'string' ? message : `Error HTTP ${res.status}`);
        return;
      }
      setEditing(false);
      router.refresh();
    } catch {
      setError('Sin conexión con el servidor.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(): Promise<void> {
    if (!suspended && !window.confirm('¿Suspender este negocio? Sus usuarios no podrán operar.')) return;
    setStatusBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/platform/tenants/${tenant.id}/status`, {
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
      setStatusBusy(false);
    }
  }

  /** Eliminar negocio desde el card del admin (requiere confirmar slug). */
  async function deleteTenant(): Promise<void> {
    const slug = window.prompt(
      `Escribe el enlace exacto (slug) del negocio para confirmar su eliminación:\n\n/${tenant.slug}`,
      tenant.slug
    );
    if (!slug) return;
    if (slug.trim().toLowerCase() !== tenant.slug.toLowerCase()) {
      setError('El slug no coincide con el del negocio actual.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/platform/tenants/${tenant.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: slug }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { message?: string };
        const message = Array.isArray(data.message) ? data.message.join(' ') : data.message;
        setError(typeof message === 'string' ? message : `Error HTTP ${res.status}`);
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
    <div className={editing ? 'admin-tenant admin-tenant-editing' : 'admin-tenant'}>
      <article className="admin-row">
        <div className="admin-cell admin-cell-main">
          <strong>{tenant.name}</strong>
          <span className="team-email">/{tenant.slug}</span>
        </div>
        <div className="admin-cell">
          <span className="pill">{tenant.plan.name}</span>
        </div>
        <div className="admin-cell">
          <span className={suspended ? 'pill pill-alta' : 'pill'}>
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
          <div className="admin-tenant-actions">
            {canImpersonate ? (
              <button
                className="button button-ghost"
                type="button"
                aria-expanded={impersonating}
                onClick={openImpersonate}
              >
                {impersonating ? 'Cancelar' : 'Entrar'}
              </button>
            ) : null}
            <button
              className="button button-ghost"
              type="button"
              aria-expanded={editing}
              onClick={openEdit}
            >
              {editing ? 'Cerrar' : 'Editar'}
            </button>
            <button className="button button-ghost" type="button" disabled={statusBusy} onClick={() => void toggleStatus()}>
              {statusBusy ? 'Guardando…' : suspended ? 'Reactivar' : 'Suspender'}
            </button>
            {canImpersonate && (
              <button
                className="button button-ghost danger"
                type="button"
                title="Eliminar negocio"
                onClick={() => void deleteTenant()}
              >
                Eliminar
              </button>
            )}
          </div>
        </div>
      </article>

      {impersonating ? (
        <form className="admin-edit-form admin-impersonate-form" onSubmit={(e) => void startImpersonation(e)}>
          <div className="field field-full">
            <label htmlFor={`impersonate-reason-${tenant.id}`}>Motivo de la impersonación</label>
            <input
              id={`impersonate-reason-${tenant.id}`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ej.: Revisar error de sincronización reportado por el cliente"
              minLength={5}
              maxLength={300}
              required
            />
            <span className="field-hint">
              Obligatorio (5 a 300 caracteres). Quedará en la auditoría junto con tu usuario y la fecha.
            </span>
          </div>
          <div className="form-row admin-edit-actions">
            <button className="button button-primary" type="submit" disabled={impersonateBusy}>
              {impersonateBusy ? 'Entrando…' : `Entrar al panel de ${tenant.name}`}
            </button>
            <button className="button button-ghost" type="button" onClick={() => setImpersonating(false)}>
              Cancelar
            </button>
          </div>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
        </form>
      ) : null}

      {editing ? (
        <form className="admin-edit-form" onSubmit={(e) => void save(e)}>
          <div className="field">
            <label htmlFor={`tenant-name-${tenant.id}`}>Nombre del negocio</label>
            <input
              id={`tenant-name-${tenant.id}`}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              required
            />
          </div>
          <div className="field">
            <label htmlFor={`tenant-slug-${tenant.id}`}>Slug (URL del panel)</label>
            <input
              id={`tenant-slug-${tenant.id}`}
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase())}
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              title="Solo minúsculas, números y guiones (sin espacios)."
              maxLength={50}
              required
            />
            <span className="field-hint">pedidos.rincon-z.cl/{slug || 'slug'}</span>
          </div>
          <div className="field">
            <label htmlFor={`tenant-plan-${tenant.id}`}>Tipo de plan</label>
            <select
              id={`tenant-plan-${tenant.id}`}
              value={planId}
              onChange={(e) => setPlanId(e.target.value)}
            >
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name} · {clp(plan.priceClp)}/mes{plan.active ? '' : ' (inactivo)'}
                </option>
              ))}
            </select>
          </div>
          <div className="form-row admin-edit-actions">
            <button className="button button-primary" type="submit" disabled={busy}>
              {busy ? 'Guardando…' : 'Guardar cambios'}
            </button>
            <button className="button button-ghost" type="button" onClick={() => setEditing(false)}>
              Cancelar
            </button>
          </div>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
        </form>
      ) : error ? (
        <p className="form-error admin-row-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

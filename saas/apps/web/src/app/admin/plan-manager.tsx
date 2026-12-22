'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

export interface PlanItem {
  id: string;
  code: string;
  name: string;
  priceClp: number;
  maxOrdersMonth: number | null;
  maxStaff: number;
  maxWaSessions: number;
  maxWaMessagesMonth: number | null;
  active: boolean;
  tenantsCount: number;
}

interface PlanForm {
  name: string;
  code: string;
  priceClp: string;
  maxOrdersMonth: string;
  maxStaff: string;
  maxWaSessions: string;
  maxWaMessagesMonth: string;
  active: boolean;
}

const EMPTY_FORM: PlanForm = {
  name: '',
  code: '',
  priceClp: '0',
  maxOrdersMonth: '',
  maxStaff: '1',
  maxWaSessions: '1',
  maxWaMessagesMonth: '',
  active: true,
};

function clp(value: number): string {
  return new Intl.NumberFormat('es-CL', {
    style: 'currency',
    currency: 'CLP',
    maximumFractionDigits: 0,
  }).format(value);
}

function formFromPlan(plan: PlanItem): PlanForm {
  return {
    name: plan.name,
    code: plan.code,
    priceClp: String(plan.priceClp),
    maxOrdersMonth: plan.maxOrdersMonth === null ? '' : String(plan.maxOrdersMonth),
    maxStaff: String(plan.maxStaff),
    maxWaSessions: String(plan.maxWaSessions),
    maxWaMessagesMonth: plan.maxWaMessagesMonth === null ? '' : String(plan.maxWaMessagesMonth),
    active: plan.active,
  };
}

function payloadFromForm(form: PlanForm) {
  const limit = (raw: string): number | null => (raw.trim() === '' ? null : Number(raw));
  return {
    name: form.name.trim(),
    code: form.code.trim().toLowerCase(),
    priceClp: Number(form.priceClp || '0'),
    maxOrdersMonth: limit(form.maxOrdersMonth),
    maxStaff: Number(form.maxStaff),
    maxWaSessions: Number(form.maxWaSessions),
    maxWaMessagesMonth: limit(form.maxWaMessagesMonth),
    active: form.active,
  };
}

export default function PlanManager({ plans, canManage }: { plans: PlanItem[]; canManage: boolean }) {
  const router = useRouter();
  const [form, setForm] = useState<PlanForm>(EMPTY_FORM);
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const formOpen = creating || editingId !== null;

  function openCreate(): void {
    setForm(EMPTY_FORM);
    setEditingId(null);
    setCreating(true);
    setError(null);
  }

  function openEdit(plan: PlanItem): void {
    setForm(formFromPlan(plan));
    setCreating(false);
    setEditingId(plan.id);
    setError(null);
  }

  function closeForm(): void {
    setCreating(false);
    setEditingId(null);
    setError(null);
  }

  async function readError(res: Response): Promise<string> {
    const data = (await res.json().catch(() => ({}))) as { message?: string | string[] };
    const message = Array.isArray(data.message) ? data.message.join(' ') : data.message;
    return typeof message === 'string' ? message : `Error HTTP ${res.status}`;
  }

  async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const url = creating ? '/api/v1/platform/plans' : `/api/v1/platform/plans/${editingId}`;
      const res = await fetch(url, {
        method: creating ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadFromForm(form)),
      });
      if (!res.ok) {
        setError(await readError(res));
        return;
      }
      closeForm();
      router.refresh();
    } catch {
      setError('Sin conexión con el servidor.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(plan: PlanItem): Promise<void> {
    if (!window.confirm(`¿Eliminar el plan "${plan.name}"? Esta acción no se puede deshacer.`)) return;
    setDeletingId(plan.id);
    setError(null);
    try {
      const res = await fetch(`/api/v1/platform/plans/${plan.id}`, { method: 'DELETE' });
      if (!res.ok) {
        setError(await readError(res));
        return;
      }
      if (editingId === plan.id) closeForm();
      router.refresh();
    } catch {
      setError('Sin conexión con el servidor.');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="plan-manager">
      {canManage ? (
        <div className="plan-manager-head">
          <button className="button button-primary" type="button" onClick={openCreate} disabled={formOpen}>
            Nuevo plan
          </button>
        </div>
      ) : null}

      {formOpen ? (
        <form className="admin-edit-form plan-form" onSubmit={(e) => void save(e)}>
          <div className="field">
            <label htmlFor="plan-name">Nombre</label>
            <input
              id="plan-name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              minLength={2}
              maxLength={60}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="plan-code">Código</label>
            <input
              id="plan-code"
              value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value.toLowerCase() })}
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              title="Minúsculas, números y guiones (sin espacios)."
              minLength={2}
              maxLength={30}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="plan-price">Precio mensual (CLP)</label>
            <input
              id="plan-price"
              type="number"
              min={0}
              max={100000000}
              step={1}
              value={form.priceClp}
              onChange={(e) => setForm({ ...form, priceClp: e.target.value })}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="plan-orders">Pedidos por mes</label>
            <input
              id="plan-orders"
              type="number"
              min={1}
              step={1}
              placeholder="Vacío = ilimitado"
              value={form.maxOrdersMonth}
              onChange={(e) => setForm({ ...form, maxOrdersMonth: e.target.value })}
            />
            <span className="field-hint">Deja vacío para ilimitado.</span>
          </div>
          <div className="field">
            <label htmlFor="plan-staff">Miembros máximos</label>
            <input
              id="plan-staff"
              type="number"
              min={1}
              max={1000}
              step={1}
              value={form.maxStaff}
              onChange={(e) => setForm({ ...form, maxStaff: e.target.value })}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="plan-wa-sessions">Sesiones de WhatsApp</label>
            <input
              id="plan-wa-sessions"
              type="number"
              min={1}
              max={100}
              step={1}
              value={form.maxWaSessions}
              onChange={(e) => setForm({ ...form, maxWaSessions: e.target.value })}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="plan-wa-messages">Mensajes WhatsApp/mes</label>
            <input
              id="plan-wa-messages"
              type="number"
              min={1}
              step={1}
              placeholder="Vacío = ilimitado"
              value={form.maxWaMessagesMonth}
              onChange={(e) => setForm({ ...form, maxWaMessagesMonth: e.target.value })}
            />
            <span className="field-hint">Deja vacío para ilimitado.</span>
          </div>
          <div className="field">
            <label htmlFor="plan-active">Estado</label>
            <select
              id="plan-active"
              value={form.active ? 'yes' : 'no'}
              onChange={(e) => setForm({ ...form, active: e.target.value === 'yes' })}
            >
              <option value="yes">Activo</option>
              <option value="no">Inactivo</option>
            </select>
          </div>
          <div className="form-row admin-edit-actions">
            <button className="button button-primary" type="submit" disabled={busy}>
              {busy ? 'Guardando…' : creating ? 'Crear plan' : 'Guardar cambios'}
            </button>
            <button className="button button-ghost" type="button" onClick={closeForm}>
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
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="admin-list">
        {plans.length === 0 ? (
          <section className="panel-card panel-wide">
            <p>Sin planes configurados.</p>
          </section>
        ) : (
          plans.map((plan) => (
            <article key={plan.id} className="admin-row admin-row-plan">
              <div className="admin-cell admin-cell-main">
                <strong>{plan.name}</strong>
                <span className="team-email">{plan.code}</span>
              </div>
              <div className="admin-cell">
                <strong>{clp(plan.priceClp)}</strong>/mes
              </div>
              <div className="admin-cell">
                <span className="admin-meta">
                  {plan.maxOrdersMonth === null ? 'Pedidos ilimitados' : `${plan.maxOrdersMonth} pedidos/mes`} ·{' '}
                  {plan.maxStaff} miembros · {plan.maxWaSessions} sesión(es) WA ·{' '}
                  {plan.maxWaMessagesMonth === null
                    ? 'mensajes WA ilimitados'
                    : `${plan.maxWaMessagesMonth} mensajes WA/mes`}
                </span>
              </div>
              <div className="admin-cell">
                <span className={plan.active ? 'pill pill-ok' : 'pill'}>
                  {plan.active ? 'Activo' : 'Inactivo'}
                </span>
                <span className="admin-meta">{plan.tenantsCount} negocio(s)</span>
              </div>
              {canManage ? (
                <div className="admin-cell admin-tenant-actions plan-actions">
                  <button className="button button-ghost" type="button" onClick={() => openEdit(plan)}>
                    Editar
                  </button>
                  <button
                    className="button button-ghost"
                    type="button"
                    disabled={plan.tenantsCount > 0 || deletingId === plan.id}
                    title={
                      plan.tenantsCount > 0
                        ? 'No se puede eliminar: hay negocios usando este plan. Desactívalo en su lugar.'
                        : 'Eliminar plan'
                    }
                    onClick={() => void remove(plan)}
                  >
                    {deletingId === plan.id ? 'Eliminando…' : 'Eliminar'}
                  </button>
                </div>
              ) : null}
            </article>
          ))
        )}
      </div>
    </div>
  );
}

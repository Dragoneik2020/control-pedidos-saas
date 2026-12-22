'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';

export interface AuditTenantOption {
  id: string;
  name: string;
  slug: string;
}

interface AuditItem {
  id: string;
  createdAt: string;
  action: string;
  actorType: string;
  actor: { id: string; name: string | null; email: string } | null;
  tenant: { id: string; name: string; slug: string } | null;
  entityType: string | null;
  entityId: string | null;
  metadata: unknown;
}

interface AuditResponse {
  items: AuditItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  actions: string[];
}

interface Filters {
  tenantId: string;
  action: string;
  actor: string;
  from: string;
  to: string;
}

const EMPTY_FILTERS: Filters = { tenantId: '', action: '', actor: '', from: '', to: '' };

const ACTION_LABEL: Record<string, string> = {
  'tenant.updated': 'Negocio editado',
  'tenant.status_changed': 'Estado cambiado',
  'tenant.created': 'Negocio creado',
  'tenant.impersonation_started': 'Impersonación iniciada',
  'tenant.impersonation_ended': 'Impersonación finalizada',
  'plan.created': 'Plan creado',
  'plan.updated': 'Plan editado',
  'plan.deleted': 'Plan eliminado',
};

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('es-CL', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Santiago',
  }).format(date);
}

function summarize(metadata: unknown): string {
  if (!metadata || typeof metadata !== 'object') return '';
  const m = metadata as Record<string, unknown>;
  const parts: string[] = [];

  if (typeof m.from === 'string' || typeof m.to === 'string') {
    parts.push(`${String(m.from ?? '—')} → ${String(m.to ?? '—')}`);
  }
  if (m.whatsappClosed === true) parts.push('WhatsApp cerrado');
  if (typeof m.reason === 'string' && m.reason.trim()) parts.push(`Motivo: ${m.reason.trim()}`);

  const changes = m.changes as Record<string, { from?: unknown; to?: unknown } | undefined> | undefined;
  if (changes && typeof changes === 'object') {
    for (const [key, change] of Object.entries(changes)) {
      if (!change) continue;
      if (change.from !== undefined || change.to !== undefined) {
        parts.push(`${key}: ${String(change.from ?? '—')} → ${String(change.to ?? '—')}`);
      }
    }
  }

  if (parts.length === 0) {
    const json = JSON.stringify(m);
    return json === '{}' ? '' : json;
  }
  return parts.join(' · ');
}

export default function AuditLog({ tenants }: { tenants: AuditTenantOption[] }) {
  const [draft, setDraft] = useState<Filters>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<Filters>(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AuditResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (applied.tenantId) params.set('tenantId', applied.tenantId);
    if (applied.action) params.set('action', applied.action);
    if (applied.actor.trim()) params.set('actor', applied.actor.trim());
    if (applied.from) params.set('from', applied.from);
    if (applied.to) params.set('to', applied.to);
    params.set('page', String(page));
    params.set('limit', '25');

    setLoading(true);
    setError(null);
    fetch(`/api/v1/platform/audit?${params.toString()}`, {
      signal: controller.signal,
      headers: { accept: 'application/json' },
    })
      .then(async (res) => {
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { message?: string } | null;
          throw new Error(body?.message ?? 'No se pudo cargar la auditoría.');
        }
        return (await res.json()) as AuditResponse;
      })
      .then((result) => setData(result))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'No se pudo cargar la auditoría.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [applied, page]);

  const actions = useMemo(() => data?.actions ?? [], [data]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setApplied({ ...draft });
  }

  function clearFilters() {
    setDraft(EMPTY_FILTERS);
    setPage(1);
    setApplied(EMPTY_FILTERS);
  }

  const total = data?.total ?? 0;
  const limit = data?.limit ?? 25;
  const totalPages = data?.totalPages ?? 1;
  const first = total === 0 ? 0 : (page - 1) * limit + 1;
  const last = Math.min(total, page * limit);

  return (
    <div className="audit-panel">
      <form className="audit-filters" onSubmit={onSubmit}>
        <div className="field">
          <label htmlFor="audit-tenant">Negocio</label>
          <select
            id="audit-tenant"
            value={draft.tenantId}
            onChange={(e) => setDraft({ ...draft, tenantId: e.target.value })}
          >
            <option value="">Todos</option>
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.slug})
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="audit-action">Acción</label>
          <select
            id="audit-action"
            value={draft.action}
            onChange={(e) => setDraft({ ...draft, action: e.target.value })}
          >
            <option value="">Todas</option>
            {actions.map((action) => (
              <option key={action} value={action}>
                {ACTION_LABEL[action] ? `${ACTION_LABEL[action]} (${action})` : action}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="audit-actor">Actor</label>
          <input
            id="audit-actor"
            type="search"
            placeholder="Correo o nombre"
            value={draft.actor}
            onChange={(e) => setDraft({ ...draft, actor: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="audit-from">Desde</label>
          <input
            id="audit-from"
            type="date"
            value={draft.from}
            onChange={(e) => setDraft({ ...draft, from: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="audit-to">Hasta</label>
          <input
            id="audit-to"
            type="date"
            value={draft.to}
            onChange={(e) => setDraft({ ...draft, to: e.target.value })}
          />
        </div>
        <div className="audit-filter-actions">
          <button className="button button-primary" type="submit" disabled={loading}>
            Filtrar
          </button>
          <button className="button button-ghost" type="button" onClick={clearFilters} disabled={loading}>
            Limpiar
          </button>
        </div>
      </form>

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      {loading && !data ? (
        <p className="admin-hint">Cargando auditoría…</p>
      ) : data && data.items.length === 0 ? (
        <section className="panel-card panel-wide">
          <p>No hay registros con esos filtros.</p>
        </section>
      ) : data ? (
        <>
          <div className="admin-list audit-list" aria-busy={loading}>
            {data.items.map((item) => {
              const detail = summarize(item.metadata);
              const who = item.actor?.name
                ? `${item.actor.name} · ${item.actor.email}`
                : item.actor?.email ?? (item.actorType === 'system' ? 'Sistema' : item.actorType);
              return (
                <article key={item.id} className="audit-row">
                  <div className="audit-cell audit-when">
                    <strong>{formatWhen(item.createdAt)}</strong>
                    <span className="admin-meta">{who}</span>
                  </div>
                  <div className="audit-cell">
                    <span className="pill">{ACTION_LABEL[item.action] ?? item.action}</span>
                    <span className="admin-meta">{item.tenant ? item.tenant.name : 'Plataforma'}</span>
                  </div>
                  <div className="audit-cell audit-detail" title={JSON.stringify(item.metadata)}>
                    {detail ? <code>{detail}</code> : <span className="admin-meta">Sin detalle</span>}
                  </div>
                </article>
              );
            })}
          </div>

          <div className="audit-pager">
            <span className="admin-meta">
              {total === 0 ? 'Sin resultados' : `Mostrando ${first}–${last} de ${total}`}
              {total > 0 ? ` · página ${page} de ${totalPages}` : ''}
            </span>
            <div className="audit-pager-actions">
              <button
                className="button button-ghost"
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={loading || page <= 1}
              >
                Anterior
              </button>
              <button
                className="button button-ghost"
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={loading || page >= totalPages}
              >
                Siguiente
              </button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

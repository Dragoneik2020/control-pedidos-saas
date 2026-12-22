import { AsyncLocalStorage } from 'node:async_hooks';

export interface SessionContext {
  token: string | null;
  userId: string | null;
  impersonatedTenantId: string | null;
  platformActorId: string | null;
}

/** Contexto de la sesión HTTP actual, disponible para todos los servicios de la petición. */
export const sessionContext = new AsyncLocalStorage<SessionContext>();

export interface ImpersonationContext {
  tenantId: string;
  platformActorId: string | null;
}

/** Devuelve la impersonación activa de la sesión actual, si existe. */
export function getImpersonation(): ImpersonationContext | null {
  const store = sessionContext.getStore();
  if (!store?.impersonatedTenantId) return null;
  return { tenantId: store.impersonatedTenantId, platformActorId: store.platformActorId };
}

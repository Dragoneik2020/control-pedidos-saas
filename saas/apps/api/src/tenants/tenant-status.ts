import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';

/** Estados que bloquean las escrituras del negocio (solo permiten lectura). */
export const WRITE_BLOCKED_STATUSES = ['suspended', 'canceled'];

const WRITE_BLOCKED_MESSAGE =
  'El negocio está suspendido: no se pueden crear ni modificar datos. Contacta al soporte para reactivarlo.';

/** Valida que el estado del negocio permita escrituras. */
export function assertWritableStatus(status: string): void {
  if (WRITE_BLOCKED_STATUSES.includes(status)) {
    throw new ForbiddenException(WRITE_BLOCKED_MESSAGE);
  }
}

/**
 * Impide crear o modificar datos cuando el negocio está suspendido o cancelado.
 * Las lecturas siguen permitidas para que el cliente vea su información y el aviso.
 */
export async function assertTenantWritable(prisma: PrismaService, tenantId: string): Promise<void> {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { status: true },
  });
  if (!tenant) throw new NotFoundException('Negocio no encontrado.');
  assertWritableStatus(tenant.status);
}

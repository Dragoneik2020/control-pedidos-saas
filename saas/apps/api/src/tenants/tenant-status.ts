import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';

/** Estados que bloquean las escrituras del negocio (solo permiten lectura). */
export const WRITE_BLOCKED_STATUSES = ['suspended', 'canceled'];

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
  if (WRITE_BLOCKED_STATUSES.includes(tenant.status)) {
    throw new ForbiddenException(
      'El negocio está suspendido: no se pueden crear ni modificar datos. Contacta al soporte para reactivarlo.',
    );
  }
}

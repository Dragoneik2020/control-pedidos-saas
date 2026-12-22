import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';
import { getImpersonation } from '../auth/session-context';
import { assertTenantWritable, assertWritableStatus } from './tenant-status';

export interface TenantAccess {
  role: string;
  impersonating: boolean;
}

/**
 * Resuelve el acceso de un usuario a un negocio.
 * Si la sesión actual está impersonando ese negocio (admin de plataforma),
 * concede rol de dueño sin crear membresías; si no, exige membresía activa.
 */
export async function resolveTenantAccess(
  prisma: PrismaService,
  userId: string,
  tenantId: string,
  roles?: string[],
  write = false,
): Promise<TenantAccess> {
  const impersonation = getImpersonation();
  if (impersonation && impersonation.tenantId === tenantId) {
    const [tenant, platformUser] = await Promise.all([
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { status: true } }),
      prisma.platformUser.findUnique({ where: { userId }, select: { role: true } }),
    ]);
    if (!tenant) throw new NotFoundException('Negocio no encontrado.');
    if (!platformUser || platformUser.role !== 'admin') {
      throw new ForbiddenException('La sesión de impersonación no tiene permisos de administrador.');
    }
    if (write) assertWritableStatus(tenant.status);
    return { role: 'owner', impersonating: true };
  }

  const membership = await prisma.membership.findFirst({
    where: { userId, tenantId, status: 'active' },
  });
  if (!membership) throw new NotFoundException('Negocio no encontrado.');
  if (roles && !roles.includes(membership.role)) {
    throw new ForbiddenException('Tu rol no permite esta acción.');
  }
  if (write) await assertTenantWritable(prisma, tenantId);
  return { role: membership.role, impersonating: false };
}

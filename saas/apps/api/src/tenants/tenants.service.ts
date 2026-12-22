import { ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Plan, Tenant } from '@prisma/client';
import type { z } from 'zod';
import { createTenantSchema } from '@pedidos/shared';
import { getConfig } from '../config';
import { PrismaService } from '../prisma/prisma.service';
import { resolveTenantAccess } from './tenant-access';

export type CreateTenantInput = z.infer<typeof createTenantSchema>;

export interface TenantWithPlan {
  tenant: Tenant & { plan: Plan };
  role: string;
}

@Injectable()
export class TenantsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Crea el negocio en trial y deja al usuario como owner. */
  async create(userId: string, input: CreateTenantInput): Promise<Tenant> {
    const plan = await this.prisma.plan.findUnique({ where: { code: 'trial' } });
    if (!plan) throw new ServiceUnavailableException('No hay plan de prueba configurado.');
    const existing = await this.prisma.tenant.findUnique({ where: { slug: input.slug } });
    if (existing) throw new ConflictException('Ese identificador de negocio ya está en uso.');
    const trialEndsAt = new Date(Date.now() + getConfig().TRIAL_DAYS * 24 * 60 * 60 * 1000);
    return this.prisma.tenant.create({
      data: {
        name: input.name,
        slug: input.slug,
        timezone: input.timezone,
        countryCode: input.countryCode,
        status: 'trial',
        planId: plan.id,
        trialEndsAt,
        memberships: { create: { userId, role: 'owner' } },
      },
    });
  }

  /** Negocio por id, solo si el usuario es miembro activo. */
  async getForMember(userId: string, tenantId: string): Promise<TenantWithPlan> {
    return this.findWithMembership(userId, { id: tenantId });
  }

  /** Negocio por slug, solo si el usuario es miembro activo. */
  async getBySlug(userId: string, slug: string): Promise<TenantWithPlan> {
    return this.findWithMembership(userId, { slug });
  }

  private async findWithMembership(
    userId: string,
    where: { id: string } | { slug: string },
  ): Promise<TenantWithPlan> {
    const tenant = await this.prisma.tenant.findUnique({ where, include: { plan: true } });
    if (!tenant) throw new NotFoundException('Negocio no encontrado.');
    const access = await resolveTenantAccess(this.prisma, userId, tenant.id);
    return { tenant, role: access.role };
  }
}

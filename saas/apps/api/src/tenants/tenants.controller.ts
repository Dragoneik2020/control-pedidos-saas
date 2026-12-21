import { BadRequestException, Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import type { User } from '@prisma/client';
import { createTenantSchema } from '@pedidos/shared';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { TenantsService, type TenantWithPlan } from './tenants.service';

@Controller('tenants')
@UseGuards(AuthGuard)
export class TenantsController {
  constructor(private readonly tenants: TenantsService) {}

  /** Crea un negocio y deja al usuario como owner. */
  @Post()
  async create(@CurrentUser() user: User, @Body() body: unknown): Promise<{ id: string; slug: string; name: string }> {
    const parsed = createTenantSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(parsed.error.issues.map((i) => i.message).join(' '));
    }
    const tenant = await this.tenants.create(user.id, parsed.data);
    return { id: tenant.id, slug: tenant.slug, name: tenant.name };
  }

  /** Negocio por slug (usado por el panel web). */
  @Get('by-slug/:slug')
  async bySlug(@CurrentUser() user: User, @Param('slug') slug: string): Promise<TenantWithPlan> {
    return this.tenants.getBySlug(user.id, slug);
  }

  /** Negocio por id. */
  @Get(':tenantId')
  async byId(@CurrentUser() user: User, @Param('tenantId') tenantId: string): Promise<TenantWithPlan> {
    return this.tenants.getForMember(user.id, tenantId);
  }
}

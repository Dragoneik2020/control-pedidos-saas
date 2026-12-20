import { z } from 'zod';
import {
  DEFAULT_COUNTRY_CODE,
  DEFAULT_CURRENCY,
  DEFAULT_TIMEZONE,
  ORDER_STATUS_DEFAULT,
  ORDER_PRIORITY_DEFAULT,
  ORDER_STATUSES,
  PRIORITIES,
  WA_EVENTS,
} from './constants';
import { isReservedSlug, isValidDateString, isValidSlug } from './utils';

export const isoDateSchema = z
  .string()
  .refine(isValidDateString, { message: 'Usa una fecha válida con formato YYYY-MM-DD.' });

export const orderStatusSchema = z.enum(ORDER_STATUSES);
export const prioritySchema = z.enum(PRIORITIES);
export const waEventSchema = z.enum(WA_EVENTS);

export const slugSchema = z
  .string()
  .trim()
  .refine(isValidSlug, {
    message: 'El slug debe tener 3–40 caracteres en minúsculas, números o guiones, sin guion al inicio ni al final.',
  })
  .refine((v) => !isReservedSlug(v), { message: 'Ese slug está reservado por el sistema.' });

export const countryCodeSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{2}$/, 'Usa un código de país de 2 letras (p. ej. CL).')
  .transform((v) => v.toUpperCase());

export const createTenantSchema = z.object({
  name: z.string().trim().min(2, 'El nombre del negocio es obligatorio.').max(120),
  slug: slugSchema,
  timezone: z.string().trim().min(1).max(64).default(DEFAULT_TIMEZONE),
  countryCode: countryCodeSchema.default(DEFAULT_COUNTRY_CODE),
});

export const updateTenantSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
    countryCode: countryCodeSchema.optional(),
    currency: z.string().trim().length(3).toUpperCase().default(DEFAULT_CURRENCY).optional(),
  })
  .refine((obj) => Object.values(obj).some((v) => v !== undefined), {
    message: 'Envía al menos un campo para actualizar.',
  });

const phoneSchema = z.string().trim().max(40).nullable().optional();

export const createOrderSchema = z.object({
  client: z.string().trim().min(1, 'El cliente es obligatorio.').max(120),
  phone: phoneSchema,
  product: z.string().trim().min(1, 'El producto es obligatorio.').max(200),
  quantity: z.coerce.number().int('La cantidad debe ser un entero.').min(1).max(100_000).default(1),
  amount: z.coerce.number().int('El monto debe ser un entero en CLP.').min(0).max(2_000_000_000).default(0),
  orderDate: isoDateSchema.optional(),
  deliveryDate: isoDateSchema,
  status: orderStatusSchema.default(ORDER_STATUS_DEFAULT),
  priority: prioritySchema.default(ORDER_PRIORITY_DEFAULT),
  notes: z.string().max(2000).nullable().optional(),
  paid: z.boolean().default(false),
});
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const updateOrderSchema = z
  .object({
    client: z.string().trim().min(1).max(120).optional(),
    phone: phoneSchema,
    product: z.string().trim().min(1).max(200).optional(),
    quantity: z.coerce.number().int().min(1).max(100_000).optional(),
    amount: z.coerce.number().int().min(0).max(2_000_000_000).optional(),
    orderDate: isoDateSchema.optional(),
    deliveryDate: isoDateSchema.optional(),
    priority: prioritySchema.optional(),
    notes: z.string().max(2000).nullable().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, {
    message: 'Envía al menos un campo para editar.',
  });
export type UpdateOrderInput = z.infer<typeof updateOrderSchema>;

export const changeStatusSchema = z.object({
  status: orderStatusSchema,
});
export type ChangeStatusInput = z.infer<typeof changeStatusSchema>;

export const markPaidSchema = z.object({
  paid: z.boolean(),
});
export type MarkPaidInput = z.infer<typeof markPaidSchema>;

export const stateLabelsSchema = z.object({
  Pendiente: z.string().trim().min(1).max(40),
  'En Proceso': z.string().trim().min(1).max(40),
  Completado: z.string().trim().min(1).max(40),
  Entregado: z.string().trim().min(1).max(40),
  Cancelado: z.string().trim().min(1).max(40),
});
export type StateLabels = z.infer<typeof stateLabelsSchema>;

export const whatsappTemplateSchema = z.object({
  body: z.string().trim().min(1, 'El mensaje no puede estar vacío.').max(2000),
  enabled: z.boolean().default(true),
});
export type WhatsappTemplateInput = z.infer<typeof whatsappTemplateSchema>;

export const listOrdersQuerySchema = z.object({
  scope: z.enum(['active', 'history', 'all']).default('active'),
  status: orderStatusSchema.optional(),
  q: z.string().trim().max(120).optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  paid: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().optional(),
});

export type ListOrdersQuery = z.infer<typeof listOrdersQuerySchema>;

export const agendaQuerySchema = z.object({
  from: isoDateSchema,
  to: isoDateSchema,
});
export type AgendaQuery = z.infer<typeof agendaQuerySchema>;

/** Estructura estándar de error de la API. */
export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
}

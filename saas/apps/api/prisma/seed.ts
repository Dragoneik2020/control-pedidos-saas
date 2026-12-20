import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/**
 * Planes iniciales provisionales (los precios y límites definitivos están
 * abiertos en docs/10-decisiones.md; el panel SaaS los podrá editar en Fase 3).
 */
const PLANS = [
  {
    code: 'trial',
    name: 'Prueba',
    priceClp: 0,
    maxOrdersMonth: 50,
    maxStaff: 2,
    maxWaSessions: 1,
    maxWaMessagesMonth: 100,
    features: { whatsapp: false, billing: false },
  },
  {
    code: 'basico',
    name: 'Básico',
    priceClp: 9900,
    maxOrdersMonth: 500,
    maxStaff: 3,
    maxWaSessions: 1,
    maxWaMessagesMonth: 1000,
    features: { whatsapp: true, billing: true },
  },
  {
    code: 'pro',
    name: 'Pro',
    priceClp: 19900,
    maxOrdersMonth: null,
    maxStaff: 10,
    maxWaSessions: 1,
    maxWaMessagesMonth: 5000,
    features: { whatsapp: true, billing: true },
  },
] as const;

async function main(): Promise<void> {
  for (const plan of PLANS) {
    await prisma.plan.upsert({
      where: { code: plan.code },
      create: {
        code: plan.code,
        name: plan.name,
        priceClp: plan.priceClp,
        maxOrdersMonth: plan.maxOrdersMonth,
        maxStaff: plan.maxStaff,
        maxWaSessions: plan.maxWaSessions,
        maxWaMessagesMonth: plan.maxWaMessagesMonth,
        features: plan.features,
        active: true,
      },
      update: {
        name: plan.name,
        priceClp: plan.priceClp,
        maxOrdersMonth: plan.maxOrdersMonth,
        maxStaff: plan.maxStaff,
        maxWaSessions: plan.maxWaSessions,
        maxWaMessagesMonth: plan.maxWaMessagesMonth,
        features: plan.features,
      },
    });
  }
  console.log(`Seed listo: ${PLANS.length} planes verificados (trial, basico, pro).`);
}

main()
  .catch((err) => {
    console.error('Error en el seed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

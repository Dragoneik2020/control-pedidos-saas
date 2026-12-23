/** Plantillas de correo transaccional (texto plano en español). */

export interface EmailContent {
  subject: string;
  text: string;
}

const SIGNATURE = '— Control de Pedidos';

function formatDateEs(date: Date, timeZone = 'America/Santiago'): string {
  return new Intl.DateTimeFormat('es-CL', { dateStyle: 'long', timeZone }).format(date);
}

const ROLE_LABEL: Record<string, string> = {
  owner: 'dueño',
  admin: 'administrador',
  operator: 'operador',
};

/** Bienvenida al crear un negocio (incluye el plazo de prueba). */
export function welcomeEmail(input: {
  businessName: string;
  panelUrl: string;
  trialEndsAt: Date | null;
}): EmailContent {
  const trialLine = input.trialEndsAt
    ? `Tu prueba gratuita está activa hasta el ${formatDateEs(input.trialEndsAt)}.\n`
    : '';
  return {
    subject: `Bienvenido a Control de Pedidos: ${input.businessName}`,
    text: `Hola:

Tu negocio "${input.businessName}" ya está creado en Control de Pedidos.
${trialLine}
Entra a tu panel para conectar Google Drive y empezar a registrar pedidos:
${input.panelUrl}

Si no creaste esta cuenta, ignora este mensaje.

${SIGNATURE}`,
  };
}

/** Invitación a unirse al equipo de un negocio. */
export function invitationEmail(input: {
  businessName: string;
  role: string;
  inviteUrl: string;
  expiresAt: Date;
}): EmailContent {
  const role = ROLE_LABEL[input.role] ?? input.role;
  return {
    subject: `Te invitaron a ${input.businessName} en Control de Pedidos`,
    text: `Hola:

Te invitaron a unirte al negocio "${input.businessName}" como ${role}.

Acepta la invitación entrando con tu cuenta de Google (el correo debe coincidir):
${input.inviteUrl}

La invitación vence el ${formatDateEs(input.expiresAt)}.

${SIGNATURE}`,
  };
}

/** Aviso de pago fallido de la suscripción. */
export function paymentFailedEmail(input: {
  businessName: string;
  billingUrl: string;
}): EmailContent {
  return {
    subject: `No pudimos procesar el pago de ${input.businessName}`,
    text: `Hola:

El último pago de la suscripción de "${input.businessName}" no se pudo procesar y la cuenta quedó con pago pendiente.

Para evitar la suspensión del servicio, revisa tu método de pago:
${input.billingUrl}

Si ya regularizaste el pago, ignora este mensaje.

${SIGNATURE}`,
  };
}

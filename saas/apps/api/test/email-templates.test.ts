import { describe, expect, it } from 'vitest';
import { invitationEmail, paymentFailedEmail, welcomeEmail } from '../src/email/email-templates';

describe('plantillas de correo transaccional', () => {
  it('bienvenida incluye el negocio, el enlace al panel y el plazo de prueba', () => {
    const content = welcomeEmail({
      businessName: 'Panadería Sol',
      panelUrl: 'https://pedidos.rincon-z.cl/panaderia-sol',
      trialEndsAt: new Date('2027-01-06T12:00:00Z'),
    });
    expect(content.subject).toContain('Panadería Sol');
    expect(content.text).toContain('https://pedidos.rincon-z.cl/panaderia-sol');
    expect(content.text).toContain('prueba gratuita');
    expect(content.text).toContain('— Control de Pedidos');
  });

  it('bienvenida omite la prueba si no hay fecha de vencimiento', () => {
    const content = welcomeEmail({
      businessName: 'Kiosco',
      panelUrl: 'https://pedidos.rincon-z.cl/kiosco',
      trialEndsAt: null,
    });
    expect(content.text).not.toContain('prueba gratuita');
  });

  it('invitación traduce el rol y entrega el enlace', () => {
    const content = invitationEmail({
      businessName: 'La noria',
      role: 'operator',
      inviteUrl: 'https://pedidos.rincon-z.cl/invitacion/token-123',
      expiresAt: new Date('2026-12-29T12:00:00Z'),
    });
    expect(content.subject).toContain('La noria');
    expect(content.text).toContain('operador');
    expect(content.text).toContain('https://pedidos.rincon-z.cl/invitacion/token-123');
  });

  it('pago fallido enlaza a la pantalla de facturación', () => {
    const content = paymentFailedEmail({
      businessName: 'La noria',
      billingUrl: 'https://pedidos.rincon-z.cl/la-noria/facturacion',
    });
    expect(content.subject).toContain('La noria');
    expect(content.text).toContain('https://pedidos.rincon-z.cl/la-noria/facturacion');
    expect(content.text).toContain('pago pendiente');
  });
});

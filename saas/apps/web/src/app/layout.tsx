import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Control de Pedidos',
    template: '%s · Control de Pedidos',
  },
  description:
    'Gestiona los pedidos de tu negocio con tu propia hoja de Google Drive y avisos por WhatsApp.',
};

export const viewport: Viewport = {
  themeColor: '#0d1321',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es-CL">
      <body>{children}</body>
    </html>
  );
}

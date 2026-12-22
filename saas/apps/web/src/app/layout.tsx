import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import PwaRegister from './pwa-register';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Control de Pedidos',
    template: '%s · Control de Pedidos',
  },
  description:
    'Gestiona los pedidos de tu negocio con tu propia hoja de Google Drive y avisos por WhatsApp.',
  applicationName: 'Control de Pedidos',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Pedidos',
  },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: '/icons/apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  themeColor: '#0d1321',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es-CL">
      <body>
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}

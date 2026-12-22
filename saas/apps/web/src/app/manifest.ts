import type { MetadataRoute } from 'next';

/** Manifest del PWA (Next lo sirve en /manifest.webmanifest y lo enlaza solo). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Control de Pedidos',
    short_name: 'Pedidos',
    description:
      'Gestiona los pedidos de tu negocio con tu propia hoja de Google Drive y avisos por WhatsApp.',
    lang: 'es-CL',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#0d1321',
    theme_color: '#0d1321',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}

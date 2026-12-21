import type { NextConfig } from 'next';

// En producción el rewrite proxyfica /api/* hacia el servicio api del compose
// (api:3001); en desarrollo apunta a la API local. Permite llamar a la API con
// rutas relativas (/api/v1/...) desde el navegador.
const defaultApiUrl = process.env.NODE_ENV === 'production' ? 'http://api:3001' : 'http://localhost:3001';
const apiInternalUrl = (process.env.API_INTERNAL_URL || process.env.API_URL || defaultApiUrl).replace(
  /\/+$/,
  '',
);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiInternalUrl}/api/:path*` }];
  },
};

export default nextConfig;

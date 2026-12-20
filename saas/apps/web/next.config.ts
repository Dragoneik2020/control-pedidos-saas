import type { NextConfig } from 'next';

// En producción, Traefik/Dokploy enruta /api/* directamente a api:3001 y este rewrite
// no se usa. En desarrollo permite llamar a la API con rutas relativas (/api/v1/...).
const apiInternalUrl = (process.env.API_INTERNAL_URL || process.env.API_URL || 'http://localhost:3001').replace(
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

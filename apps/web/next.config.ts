import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@mbms/api-client'],
  poweredByHeader: false,
  // Web dan API tampil di satu alamat, supaya cookie sesi tidak perlu dibuka ke domain lain.
  // Di UAT dan produksi, reverse proxy yang meneruskan /api langsung ke API.
  async rewrites() {
    if (process.env.NODE_ENV === 'production') return [];
    const api = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3001';
    return [{ source: '/api/:path*', destination: `${api}/api/:path*` }];
  },
};

export default nextConfig;

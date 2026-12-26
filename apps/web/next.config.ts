import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@mbms/api-client'],
  poweredByHeader: false,
};

export default nextConfig;

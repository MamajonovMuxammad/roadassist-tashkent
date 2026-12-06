import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: false,
  allowedDevOrigins: ['10.123.60.198', 'localhost', '127.0.0.1'],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;

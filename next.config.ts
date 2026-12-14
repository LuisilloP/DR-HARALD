import type { NextConfig } from "next";

// Sitio estático (next build genera ./out) servido por Cloudflare Workers Static Assets.
const nextConfig: NextConfig = {
  output: "export",
  reactCompiler: true,
  images: {
    // Sin servidor de Next no hay optimizador de imágenes: se sirven tal cual (ya en WebP).
    unoptimized: true,
  },
};

export default nextConfig;

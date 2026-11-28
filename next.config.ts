import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // as rotas leem o bundle do disco; garante o arquivo dentro da função da Vercel
  outputFileTracingIncludes: {
    "/api/**": ["./src/data/replay-bundle.json", "./src/data/linhas-gtfs.json"],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

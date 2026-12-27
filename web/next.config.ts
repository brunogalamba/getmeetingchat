import type { NextConfig } from 'next';

const config: NextConfig = {
  // Os testes usam pastas próprias, para rodar em paralelo e junto com o npm run dev.
  distDir: process.env.PASTA_BUILD || '.next',
  // Só em desenvolvimento: deixa o vMix de outro computador abrir o GC pelo IP deste.
  allowedDevOrigins: process.env.IP_REDE_LOCAL ? [process.env.IP_REDE_LOCAL] : [],
  // O indicador de desenvolvimento apareceria por cima do GC no vMix.
  devIndicators: false,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Content-Security-Policy', value: "object-src 'none'; base-uri 'none'; form-action 'self'" },
        ],
      },
      ...['/painel', '/entrar', '/moderador'].map((source) => ({
        source,
        headers: [{ key: 'Content-Security-Policy', value: "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" }],
      })),
    ];
  },
};

export default config;

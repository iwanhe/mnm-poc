import { build } from 'esbuild';

/**
 * Menjadikan API satu berkas. Netlify hanya mencari paket milik apps/web, tempat fungsinya berada,
 * sehingga paket milik apps/api harus sudah ikut di dalamnya.
 */
await build({
  entryPoints: ['dist/netlify/handler.js'],
  outfile: 'dist/netlify-bundle.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  // NestJS mengenali provider dari nama class-nya.
  keepNames: true,
  banner: {
    js: "import { createRequire as requireFrom } from 'node:module'; const require = requireFrom(import.meta.url);",
  },
  // Paket opsional NestJS yang tidak dipakai. Tidak adanya paket ini sudah ditangani NestJS.
  external: [
    '@nestjs/microservices',
    '@nestjs/websockets',
    '@fastify/static',
    'class-transformer/storage',
  ],
  logLevel: 'warning',
});

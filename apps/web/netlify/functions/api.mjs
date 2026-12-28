// Cookie secure dan pemeriksaan konfigurasi wajib berlaku seperti di server lain.
process.env.NODE_ENV = 'production';
const { handle } = await import('../../../api/dist/netlify-bundle.mjs');

/** Menjalankan API NestJS di alamat yang sama dengan web. */
export default function api(request, context) {
  return handle(request, context.ip);
}

export const config = { path: '/api/*' };

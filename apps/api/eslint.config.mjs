import base from '../../eslint.config.base.mjs';

const message = 'Akses database hanya lewat DbService (src/platform/db).';

export default [
  { ignores: ['dist/**', 'src/generated/**'] },
  ...base,
  {
    // Client langsung melewati konteks organisasi, retry, dan aturan transaksi.
    files: ['src/**/*.ts'],
    ignores: ['src/platform/db/**'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'pg', message },
            { name: '@prisma/client', message },
            { name: '@prisma/adapter-pg', message },
          ],
          patterns: [{ group: ['**/generated/prisma/**'], message, allowTypeImports: true }],
        },
      ],
    },
  },
];

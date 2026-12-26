import prettier from 'eslint-config-prettier';
import next from 'eslint-config-next/core-web-vitals';
import nextTypescript from 'eslint-config-next/typescript';

const config = [{ ignores: ['.next/**', 'next-env.d.ts'] }, ...next, ...nextTypescript, prettier];

export default config;

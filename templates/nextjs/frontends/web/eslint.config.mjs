import { defineConfig, globalIgnores } from 'eslint/config';
import next from '@next/eslint-plugin-next';
import hooks from 'eslint-plugin-react-hooks';
import ts from 'typescript-eslint';

export default defineConfig([
  globalIgnores([
    '.next/**',
    'next-env.d.ts',
    'src/api/schema.d.ts',
    'src/gen/**',
    'playwright-report/**',
    'test-results/**',
  ]),
  ...ts.configs.recommended,
  next.configs['core-web-vitals'],
  hooks.configs.flat.recommended,
]);

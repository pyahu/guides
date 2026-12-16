import { defineConfig, globalIgnores } from 'eslint/config';
import next from '@next/eslint-plugin-next';
import hooks from 'eslint-plugin-react-hooks';
import ts from 'typescript-eslint';

export default defineConfig([
  globalIgnores([
    '**/.next/**',
    '**/build/**',
    '**/.gradle/**',
    '.pyahu/**',
    '**/next-env.d.ts',
    'packages/session-client/schema.d.ts',
    'verticals/*/api/gen/**',
    'playwright-report/**',
    'test-results/**',
  ]),
  ...ts.configs.recommended,
  next.configs['core-web-vitals'],
  { settings: { next: { rootDir: ['portal/', 'verticals/*/web/'] } } },
  hooks.configs.flat.recommended,
]);

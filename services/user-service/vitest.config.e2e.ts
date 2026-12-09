import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Set before AppModule is imported (the logger reads LOG_LEVEL then). No database needed.
    env: { NODE_ENV: 'test', LOG_LEVEL: 'silent', JWT_SECRET: 'e2e-secret', INTERNAL_API_KEY: 'e2e-key' },
  },
});

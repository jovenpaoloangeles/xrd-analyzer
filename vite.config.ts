import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { visualizer } from 'rollup-plugin-visualizer';

export default defineConfig({
  base: '/xrd-analyzer/',
  // `ANALYZE=1 npm run build` writes stats.html
  plugins: [react(), ...(process.env.ANALYZE ? [visualizer()] : [])],
  build: { chunkSizeWarningLimit: 1300 },
  worker: { format: 'es' },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/setupTests.ts',
    coverage: { include: ['src/core/**/*.ts', 'src/app/**/*.ts'] },
  },
});

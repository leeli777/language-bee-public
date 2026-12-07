import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  root: fileURLToPath(new URL('../..', import.meta.url)),
  plugins: [react()],
  define: { 'import.meta.env.FEATURE_AUTO_TRANSLATE': 'false' },
  optimizeDeps: { entries: ['tests/browser/*.html'] },
  resolve: { dedupe: ['react', 'react-dom'], alias: { '@': fileURLToPath(new URL('../../src', import.meta.url)) } },
  server: { host: '127.0.0.1', port: 4179, strictPort: true },
});

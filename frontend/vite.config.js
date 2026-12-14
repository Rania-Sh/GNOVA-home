import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// During development, requests to /api go to the Node.js backend on port 8000.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:8000' } },
  test: { environment: 'jsdom', include: ['src/**/*.test.js'], restoreMocks: true, unstubEnvs: true },
  
});


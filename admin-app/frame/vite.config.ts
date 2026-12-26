import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The sealed frame is built on its own, as one plain script: a page with no origin may run a script from ours, but
// may not load modules, fonts or data from it. So everything it needs is inside the one file.
export default defineConfig({
  plugins: [react()],
  publicDir: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: 'frame-dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 3000,
    lib: { entry: 'frame/main.tsx', formats: ['iife'], name: 'DashboardFrame', fileName: () => 'frame.js' },
  },
});

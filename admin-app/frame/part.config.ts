import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The frame's big parts, each a script of its own: `--mode flint` (flint.tsx) and `--mode coast3d` (coast3d.tsx).
// They borrow React from the first script, which puts it on the page (main.tsx). Like it, each has everything inside.
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    {
      // Flint carries maps of the world: 1.8 MB, half of its size. The kit's own maps are better for our waters, so they
      // stay out, and Flint's two map charts are not offered to the model.
      name: 'without-world-maps',
      enforce: 'pre' as const,
      resolveId: (id: string) => (/geo\/lazy\/[\w-]+$/.test(id) ? '\0no-map' : null),
      load: (id: string) => (id === '\0no-map' ? 'export default null;' : null),
    },
  ],
  publicDir: false as const,
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: 'frame-dist',
    emptyOutDir: false,
    chunkSizeWarningLimit: 3000,
    lib: { entry: `frame/${mode}.tsx`, formats: ['iife' as const], name: `Dashboard${mode[0].toUpperCase()}${mode.slice(1)}`, fileName: () => `${mode}.js` },
    rollupOptions: {
      external: ['react', 'react/jsx-runtime'],
      output: { globals: { react: 'FrameReact', 'react/jsx-runtime': 'FrameJsx' } },
    },
  },
}));

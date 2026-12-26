import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The photos are served at the public site's own address, as they are when it is deployed.
const API = 'http://localhost:8797';

export default defineConfig({
  plugins: [react()],
  server: { port: 5183, strictPort: true, proxy: { '/photos/': API, '/photos-small/': API } },
});

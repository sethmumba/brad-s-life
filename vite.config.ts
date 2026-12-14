import { defineConfig } from 'vite';

export default defineConfig({
  root: 'client',
  build: { outDir: '../dist', emptyOutDir: true },
  // The browser calls `/api/*` on its own origin; in dev that is this Vite
  // server, so forward it to the local handler server (`npm run dev:api`).
  
  server: {
    //cloudflare
    host: '0.0.0.0',
    allowedHosts: true,
    
    proxy: { '/api': 'http://localhost:8787' },
  },
});

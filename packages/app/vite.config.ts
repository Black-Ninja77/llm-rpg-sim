import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export default defineConfig({
  root: '.',
  build: { outDir: 'dist', emptyOutDir: true },
  server: {
    port: 5173,
    strictPort: false,
    proxy: {
      '/llm-proxy': {
        target: 'http://127.0.0.1:5001',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/llm-proxy/, '')
      }
    }
  },
  plugins: [
    {
      name: 'serve-world-fixture',
      configureServer(server) {
        server.middlewares.use('/api/world', (_req, res) => {
          const data = readFileSync(
            resolve(import.meta.dirname, '../../fixtures/first-playable-world/world.json'),
            'utf8'
          );
          res.setHeader('Content-Type', 'application/json');
          res.end(data);
        });
        server.middlewares.use('/api/schedules', (_req, res) => {
          const schedules = ['alice-daily.yaml', 'bob-daily.yaml', 'clara-daily.yaml'].map((filename) => ({
            filename,
            content: readFileSync(resolve(import.meta.dirname, `../../fixtures/first-playable-world/schedules/${filename}`), 'utf8')
          }));
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(schedules));
        });
      }
    }
  ]
});

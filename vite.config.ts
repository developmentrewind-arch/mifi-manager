import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

interface ProxyRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  on(event: 'data', listener: (chunk: Uint8Array) => void): void;
  on(event: 'end', listener: () => void): void;
}

interface ProxyResponse {
  statusCode: number;
  setHeader(name: string, value: string): void;
  end(body?: string): void;
}

function decodeChunks(chunks: Uint8Array[]): string {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(merged);
}

function mifiRouterProxyPlugin(): Plugin {
  return {
    name: 'mifi-router-proxy',
    configureServer(server) {
      server.middlewares.use('/api/router-proxy', (req, res) => {
        const proxyReq = req as unknown as ProxyRequest;
        const proxyRes = res as unknown as ProxyResponse;
        if (proxyReq.method !== 'POST') {
          proxyRes.statusCode = 405;
          proxyRes.end('Method Not Allowed');
          return;
        }
        const targetHost = String(proxyReq.headers['x-router-host'] ?? '192.168.100.1')
          .trim()
          .replace(/^https?:\/\//i, '')
          .replace(/[/#?].*$/, '');

        if (!/^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(targetHost)) {
          proxyRes.statusCode = 400;
          proxyRes.setHeader('Content-Type', 'application/json');
          proxyRes.end(JSON.stringify({ reply: 'error', message: 'Invalid router host' }));
          return;
        }

        const chunks: Uint8Array[] = [];
        proxyReq.on('data', (chunk: Uint8Array) => chunks.push(chunk));
        proxyReq.on('end', async () => {
          try {
            const rawBody = decodeChunks(chunks);
            const authHeader = String(proxyReq.headers['authorization'] ?? '');
            const upstream = await fetch(`http://${targetHost}/himiapi/json`, {
              method: 'POST',
              headers: {
                Accept: 'application/json, text/plain, */*',
                'Content-Type': 'application/json;charset=UTF-8',
                Authorization: authHeader,
              },
              body: rawBody,
              signal: AbortSignal.timeout(8000),
            });
            const text = await upstream.text();
            proxyRes.statusCode = upstream.status;
            proxyRes.setHeader('Content-Type', 'application/json; charset=utf-8');
            proxyRes.end(text);
          } catch {
            proxyRes.statusCode = 502;
            proxyRes.setHeader('Content-Type', 'application/json');
            proxyRes.end(JSON.stringify({ error: 'Router unreachable' }));
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), mifiRouterProxyPlugin()],
  resolve: {
    alias: {
      '@': new URL('./src', import.meta.url).pathname,
    },
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
});

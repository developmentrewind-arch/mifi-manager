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

function sanitizeHost(raw: unknown, fallback: string): string | null {
  const targetHost = String(raw ?? fallback)
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/[/#?].*$/, '');
  return /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(targetHost) ? targetHost : null;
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
        const targetHost = sanitizeHost(proxyReq.headers['x-router-host'], '192.168.100.1');
        if (!targetHost) {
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

      server.middlewares.use('/api/hilink-proxy', (req, res) => {
        const proxyReq = req as unknown as ProxyRequest;
        const proxyRes = res as unknown as ProxyResponse;
        const method = proxyReq.method === 'POST' ? 'POST' : proxyReq.method === 'GET' ? 'GET' : null;
        if (!method) {
          proxyRes.statusCode = 405;
          proxyRes.end('Method Not Allowed');
          return;
        }

        const targetHost = sanitizeHost(proxyReq.headers['x-router-host'], '192.168.8.1');
        const targetPath = String(proxyReq.headers['x-hilink-path'] ?? '').trim();
        if (!targetHost || !/^\/api\/[a-zA-Z0-9/_-]+$/.test(targetPath)) {
          proxyRes.statusCode = 400;
          proxyRes.setHeader('Content-Type', 'application/xml; charset=utf-8');
          proxyRes.end('<?xml version="1.0" encoding="UTF-8"?><error><code>-1</code><message>Invalid host or path</message></error>');
          return;
        }

        const chunks: Uint8Array[] = [];
        proxyReq.on('data', (chunk: Uint8Array) => chunks.push(chunk));
        proxyReq.on('end', async () => {
          try {
            const headers: Record<string, string> = {
              Accept: 'text/xml, application/xml, */*',
            };
            const token = String(proxyReq.headers['x-hilink-token'] ?? '').trim();
            const cookie = String(proxyReq.headers['x-hilink-cookie'] ?? '').trim();
            if (token) headers['__RequestVerificationToken'] = token;
            if (cookie) headers['Cookie'] = cookie;
            const rawBody = method === 'POST' ? decodeChunks(chunks) : undefined;
            if (method === 'POST') {
              headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
            }

            const upstream = await fetch(`http://${targetHost}${targetPath}`, {
              method,
              headers,
              body: rawBody,
              signal: AbortSignal.timeout(8000),
            });
            const text = await upstream.text();
            const nextToken =
              upstream.headers.get('__requestverificationtokenone') ||
              upstream.headers.get('__requestverificationtoken') ||
              '';
            const setCookie = upstream.headers.get('set-cookie') || '';
            if (nextToken) proxyRes.setHeader('X-HiLink-Token', nextToken);
            if (setCookie) proxyRes.setHeader('X-HiLink-Cookie', setCookie);
            proxyRes.statusCode = upstream.status;
            proxyRes.setHeader('Content-Type', 'application/xml; charset=utf-8');
            proxyRes.end(text);
          } catch {
            proxyRes.statusCode = 502;
            proxyRes.setHeader('Content-Type', 'application/xml; charset=utf-8');
            proxyRes.end('<?xml version="1.0" encoding="UTF-8"?><error><code>-2</code><message>Router unreachable</message></error>');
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

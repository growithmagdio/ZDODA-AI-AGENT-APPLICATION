/**
 * Vercel entry (free setup). /api/index.mjs at the repo root re-exports this handler and
 * vercel.json rewrites /api/* to it. Runs the same Express app as Cloud Functions.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from './app.js';

process.env.INGEST_MODE ??= 'background';
const app = createApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
  // The rewrite passes the original path as ?__p=… in case the platform hands us the rewritten URL.
  const url = new URL(req.url || '/', 'http://x');
  const p = url.searchParams.get('__p');
  if (p !== null && !url.pathname.startsWith('/api/v1')) {
    url.searchParams.delete('__p');
    const qs = url.searchParams.toString();
    req.url = `/api/${p.replace(/^\/+/, '')}${qs ? `?${qs}` : ''}`;
  } else if (p !== null) {
    url.searchParams.delete('__p');
    const qs = url.searchParams.toString();
    req.url = `${url.pathname}${qs ? `?${qs}` : ''}`;
  }
  return (app as any)(req, res);
}

/**
 * Free hosting pieces: Supabase Storage adapter, cron endpoints, the Vercel entry, queued-source sweep.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { FieldValue } from 'firebase-admin/firestore';

describe('Supabase Storage adapter', () => {
  const calls: { method: string; url: string; headers: any; body: any }[] = [];
  beforeAll(() => {
    process.env.SUPABASE_URL = 'https://abc.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    calls.length = 0;
  });
  const stubFetch = (respond: (url: string, method: string) => Response) =>
    vi.stubGlobal('fetch', async (url: string, init: any = {}) => {
      calls.push({ method: init.method || 'GET', url, headers: init.headers, body: init.body });
      return respond(url, init.method || 'GET');
    });

  it('creates the bucket once, uploads, downloads, deletes and builds public + signed URLs', async () => {
    const { SupabaseBucket } = await import('../lib/supabase-bucket.js');
    stubFetch((url, method) => {
      if (url.endsWith('/bucket')) return new Response(JSON.stringify({ message: 'The resource already exists' }), { status: 400 });
      if (method === 'GET') return new Response('file-bytes');
      if (url.includes('/object/sign/')) return new Response(JSON.stringify({ signedURL: '/object/sign/zdoda-private/a%20b.txt?token=t' }));
      return new Response('{}');
    });
    const b = new SupabaseBucket('zdoda-private', false);
    await b.file('ws/1/a b.txt').save(Buffer.from('hi'), { contentType: 'text/plain' });
    await b.file('ws/1/c.txt').save(Buffer.from('yo'));
    expect(calls.filter((c) => c.url.endsWith('/bucket'))).toHaveLength(1);
    const upload = calls.find((c) => c.url.includes('/object/zdoda-private/ws/1/a%20b.txt'))!;
    expect(upload.method).toBe('POST');
    expect(upload.headers['x-upsert']).toBe('true');
    expect(upload.headers.authorization).toBe('Bearer service-key');
    const [buf] = await b.file('ws/1/a b.txt').download();
    expect(buf.toString()).toBe('file-bytes');
    await b.file('ws/1/a b.txt').delete();
    expect(JSON.parse(calls.at(-1)!.body)).toEqual({ prefixes: ['ws/1/a b.txt'] });
    expect(b.publicUrl('x/y.png')).toBe('https://abc.supabase.co/storage/v1/object/public/zdoda-private/x/y.png');
    expect(await b.signedUrl('a b.txt')).toBe('https://abc.supabase.co/storage/v1/object/sign/zdoda-private/a%20b.txt?token=t');
  });

  it('surfaces upload errors', async () => {
    const { SupabaseBucket } = await import('../lib/supabase-bucket.js');
    stubFetch((url) => (url.endsWith('/bucket') ? new Response('{}') : new Response('nope', { status: 403 })));
    await expect(new SupabaseBucket('p', false).file('x').save(Buffer.from('1'))).rejects.toThrow(/upload failed \(403\)/);
  });
});

describe('cron endpoints + Vercel entry', () => {
  it('rejects bad secrets and runs jobs with the right one (header, bearer, query)', async () => {
    process.env.CRON_SECRET = 'cron-test-secret';
    const { createApp } = await import('../app.js');
    const app = createApp();
    expect((await request(app).get('/api/v1/cron/minute')).status).toBe(401);
    expect((await request(app).get('/api/v1/cron/minute').set('authorization', 'Bearer wrong')).status).toBe(401);
    const ok = await request(app).get('/api/v1/cron/minute').set('authorization', 'Bearer cron-test-secret');
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ ok: true, campaigns: { dialed: 0 } });
    expect((await request(app).get('/api/v1/cron/daily').set('x-cron-secret', 'cron-test-secret')).status).toBe(200);
    expect((await request(app).get('/api/v1/cron/minute?secret=cron-test-secret')).status).toBe(200);
  });

  it('Vercel handler restores the original path from ?__p=', async () => {
    const { default: handler } = await import('../vercel.js');
    const a = await request(handler as any).get('/api?__p=v1/health');
    expect(a.status).toBe(200);
    expect(a.body.service).toBe('zdoda-api');
    expect((await request(handler as any).get('/api/v1/health?__p=v1/health')).status).toBe(200);
  });
});

describe('queued knowledge sweep', () => {
  it('indexes sources that were queued but never processed, and gives up after 3 tries', async () => {
    const { paths } = await import('../firebase.js');
    const { processQueuedSources } = await import('../rag/ingest.js');
    const ws = `sweep-${Date.now()}`;
    const old = new Date(Date.now() - 10 * 60_000);
    const fresh = await paths.sources(ws).add({ type: 'text', name: 'Hours', text: 'We are open Monday to Friday from 9am to 6pm. Closed on Sundays.', status: 'queued', updatedAt: old, createdAt: old });
    const stuck = await paths.sources(ws).add({ type: 'text', name: 'X', text: 'y', status: 'processing', sweepAttempts: 3, updatedAt: old, createdAt: old });
    const recent = await paths.sources(ws).add({ type: 'text', name: 'New', text: 'Brand new text content here for indexing.', status: 'queued', updatedAt: FieldValue.serverTimestamp(), createdAt: FieldValue.serverTimestamp() });
    await processQueuedSources(30_000);
    expect((await fresh.get()).get('status')).toBe('ready');
    expect((await fresh.get()).get('chunkCount')).toBeGreaterThan(0);
    expect((await stuck.get()).get('status')).toBe('failed');
    expect((await recent.get()).get('status')).toBe('queued');
  });
});

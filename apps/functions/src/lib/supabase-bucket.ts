/**
 * Supabase Storage adapter with the small slice of the Cloud Storage `bucket().file()` API we use.
 * Free plan: 1 GB. Talks to the REST API directly (no SDK).
 *   SUPABASE_URL=https://<ref>.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY=<service_role or sb_secret_… key>
 * Buckets are created on first use (private: zdoda-private, public: zdoda-public).
 */
const base = () => (process.env.SUPABASE_URL || '').replace(/\/$/, '') + '/storage/v1';
const key = () => (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '').trim();
const headers = (extra: Record<string, string> = {}) => ({ apikey: key(), authorization: `Bearer ${key()}`, ...extra });
const encodePath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

async function fail(res: Response, what: string): Promise<never> {
  const body = await res.text().catch(() => '');
  throw new Error(`Supabase Storage ${what} failed (${res.status}): ${body.slice(0, 200)}`);
}

export class SupabaseBucket {
  private ready: Promise<void> | null = null;
  constructor(public name: string, private isPublic: boolean) {}

  ensureExists() {
    return this.ensure();
  }

  /** Creates the bucket once per process; "already exists" is fine. */
  private ensure() {
    this.ready ??= (async () => {
      const res = await fetch(`${base()}/bucket`, {
        method: 'POST',
        headers: headers({ 'content-type': 'application/json' }),
        body: JSON.stringify({ id: this.name, name: this.name, public: this.isPublic }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        if (!/already exists|Duplicate|409/i.test(text) && res.status !== 409) {
          this.ready = null;
          throw new Error(`Supabase Storage bucket "${this.name}" could not be created (${res.status}): ${text.slice(0, 200)}`);
        }
      }
    })();
    return this.ready;
  }

  publicUrl(path: string) {
    return `${base()}/object/public/${this.name}/${encodePath(path)}`;
  }

  /** Short-lived link to a private file. */
  async signedUrl(path: string, expiresInSeconds = 900) {
    const res = await fetch(`${base()}/object/sign/${this.name}/${encodePath(path)}`, {
      method: 'POST',
      headers: headers({ 'content-type': 'application/json' }),
      body: JSON.stringify({ expiresIn: expiresInSeconds }),
    });
    if (!res.ok) await fail(res, 'sign');
    const json: any = await res.json();
    const rel = String(json.signedURL || json.signedUrl || '');
    return rel.startsWith('http') ? rel : `${base()}${rel.startsWith('/') ? '' : '/'}${rel}`;
  }

  file(path: string) {
    const url = `${base()}/object/${this.name}/${encodePath(path)}`;
    return {
      save: async (buf: Buffer, opts?: { contentType?: string }) => {
        await this.ensure();
        const res = await fetch(url, {
          method: 'POST',
          headers: headers({ 'content-type': opts?.contentType || 'application/octet-stream', 'x-upsert': 'true', 'cache-control': '3600' }),
          body: new Uint8Array(buf),
        });
        if (!res.ok) await fail(res, 'upload');
      },
      download: async (): Promise<[Buffer]> => {
        const res = await fetch(url, { headers: headers() });
        if (!res.ok) await fail(res, 'download');
        return [Buffer.from(await res.arrayBuffer())];
      },
      delete: async () => {
        const res = await fetch(`${base()}/object/${this.name}`, {
          method: 'DELETE',
          headers: headers({ 'content-type': 'application/json' }),
          body: JSON.stringify({ prefixes: [path] }),
        });
        if (!res.ok && res.status !== 404) await fail(res, 'delete');
      },
      contentType: async () => undefined as string | undefined,
    };
  }
}

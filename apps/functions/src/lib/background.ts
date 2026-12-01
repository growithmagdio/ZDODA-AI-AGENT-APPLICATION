/**
 * Runs work after the HTTP response is sent.
 *  - On Vercel: waitUntil keeps the function alive until the promise settles (up to maxDuration).
 *  - Elsewhere (local dev, a long-running server): the process stays up anyway.
 */
let waitUntilFn: ((p: Promise<unknown>) => void) | null | undefined;

async function resolveWaitUntil() {
  if (waitUntilFn !== undefined) return waitUntilFn;
  if (!process.env.VERCEL) return (waitUntilFn = null);
  try {
    const mod: any = await import('@vercel/functions');
    waitUntilFn = typeof mod.waitUntil === 'function' ? mod.waitUntil : null;
  } catch {
    waitUntilFn = null;
  }
  return waitUntilFn;
}

export function background(task: () => Promise<unknown>) {
  const p = task().catch((e) => console.error('[background] task failed', e));
  void resolveWaitUntil().then((w) => w?.(p));
  return p;
}

/** Milliseconds left before the platform stops this invocation (Infinity when unknown). */
export async function timeLeftMs(): Promise<number> {
  if (!process.env.VERCEL) return Infinity;
  try {
    const mod: any = await import('@vercel/functions');
    const d: Date | undefined = mod.getDeadline?.();
    return d ? d.getTime() - Date.now() : Infinity;
  } catch {
    return Infinity;
  }
}

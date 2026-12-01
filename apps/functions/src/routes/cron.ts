/**
 * Scheduled jobs as plain HTTP endpoints, for hosts without Cloud Scheduler (the free setup).
 *   GET /api/v1/cron/minute → campaign dialer + knowledge indexing sweep   (cron-job.org, every minute)
 *   GET /api/v1/cron/daily  → website knowledge re-sync                    (Vercel Cron, once a day)
 * Auth: `Authorization: Bearer <CRON_SECRET>` (what Vercel Cron sends), `x-cron-secret`, or `?secret=`.
 */
import { Router, type Request } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';
import { h, AppError } from '../lib/http.js';
import { runCampaignTick } from './campaigns.js';
import { runKnowledgeResync } from './knowledge.js';
import { processQueuedSources } from '../rag/ingest.js';
import { timeLeftMs } from '../lib/background.js';

export const cronRouter = Router();

function authorized(req: Request) {
  const secret = config.cronSecret;
  if (!secret) return false;
  const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const given = bearer || String(req.headers['x-cron-secret'] || '') || String(req.query.secret || '');
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

cronRouter.use((req, _res, next) => {
  if (!config.cronSecret) return next(new AppError(503, 'CRON_DISABLED', 'Set CRON_SECRET to enable scheduled jobs'));
  if (!authorized(req)) return next(new AppError(401, 'UNAUTHORIZED', 'Bad cron secret'));
  next();
});

async function budget() {
  const left = await timeLeftMs();
  return Number.isFinite(left) ? Math.max(5_000, left - 20_000) : 240_000;
}

cronRouter.get(
  '/minute',
  h(async (_req, res) => {
    const campaigns = await runCampaignTick().catch((e) => ({ error: String(e?.message || e) }));
    const knowledge = await processQueuedSources(await budget()).catch((e) => ({ error: String(e?.message || e) }));
    res.json({ ok: true, campaigns, knowledge });
  })
);

cronRouter.get(
  '/daily',
  h(async (_req, res) => {
    const resync = await runKnowledgeResync();
    const knowledge = await processQueuedSources(await budget()).catch((e) => ({ error: String(e?.message || e) }));
    res.json({ ok: true, resync, knowledge });
  })
);

// Deploys Firestore security rules + indexes with the service account in FIREBASE_SERVICE_ACCOUNT.
// Runs during the Vercel build (free setup) so there is nothing else to deploy. Never fails the build:
// problems are printed as warnings, and the steps are idempotent.
//   node apps/functions/scripts/sync-firestore.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { cert } from 'firebase-admin/app';

const repo = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const warn = (...a) => console.warn('[sync-firestore] WARNING:', ...a);
const log = (...a) => console.log('[sync-firestore]', ...a);

async function main() {
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production') return log('preview build — skipping rules/index sync');
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || '').trim();
  if (!raw) return log('FIREBASE_SERVICE_ACCOUNT not set — skipping rules/index sync');
  const sa = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
  if (sa.private_key) sa.private_key = String(sa.private_key).replace(/\\n/g, '\n');
  const project = sa.project_id;
  const { access_token } = await cert(sa).getAccessToken();
  const api = async (method, url, body) => {
    const res = await fetch(url, {
      method,
      headers: { authorization: `Bearer ${access_token}`, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* not json */ }
    return { status: res.status, ok: res.ok, json, text };
  };

  // ---- Security rules ------------------------------------------------------
  const RULES = 'https://firebaserules.googleapis.com/v1';
  const source = readFileSync(join(repo, 'firebase/firestore.rules'), 'utf8');
  const release = await api('GET', `${RULES}/projects/${project}/releases/cloud.firestore`);
  let same = false;
  if (release.ok && release.json?.rulesetName) {
    const current = await api('GET', `${RULES}/${release.json.rulesetName}`);
    same = current.json?.source?.files?.[0]?.content === source;
  }
  if (same) log('rules unchanged');
  else {
    const rs = await api('POST', `${RULES}/projects/${project}/rulesets`, { source: { files: [{ name: 'firestore.rules', content: source }] } });
    if (!rs.ok) warn('could not create ruleset:', rs.status, rs.text.slice(0, 300));
    else {
      const name = `projects/${project}/releases/cloud.firestore`;
      const upd = release.ok
        ? await api('PATCH', `${RULES}/${name}`, { release: { name, rulesetName: rs.json.name } })
        : await api('POST', `${RULES}/projects/${project}/releases`, { name, rulesetName: rs.json.name });
      upd.ok ? log('rules deployed') : warn('could not release rules:', upd.status, upd.text.slice(0, 300));
    }
  }

  // ---- Indexes ---------------------------------------------------------------
  const FS = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)`;
  const cfg = JSON.parse(readFileSync(join(repo, 'firebase/firestore.indexes.json'), 'utf8'));
  for (const idx of cfg.indexes || []) {
    const r = await api('POST', `${FS}/collectionGroups/${idx.collectionGroup}/indexes`, { queryScope: idx.queryScope || 'COLLECTION', fields: idx.fields });
    if (r.ok) log(`index ${idx.collectionGroup} (${idx.fields.map((f) => f.fieldPath).join(', ')}) creating`);
    else if (r.status === 409) log(`index ${idx.collectionGroup} exists`);
    else warn(`index ${idx.collectionGroup}:`, r.status, r.text.slice(0, 300));
  }
  for (const ov of cfg.fieldOverrides || []) {
    const url = `${FS}/collectionGroups/${ov.collectionGroup}/fields/${ov.fieldPath}`;
    const cur = await api('GET', url);
    const hasGroup = (cur.json?.indexConfig?.indexes || []).some((i) => i.queryScope === 'COLLECTION_GROUP');
    if (hasGroup) { log(`field ${ov.collectionGroup}.${ov.fieldPath} ok`); continue; }
    const indexes = ov.indexes.map((i) => ({
      queryScope: i.queryScope,
      fields: [{ fieldPath: ov.fieldPath, ...(i.arrayConfig ? { arrayConfig: i.arrayConfig } : { order: i.order }) }],
    }));
    const r = await api('PATCH', `${url}?updateMask=indexConfig`, { indexConfig: { indexes } });
    r.ok ? log(`field ${ov.collectionGroup}.${ov.fieldPath} updating`) : warn(`field ${ov.collectionGroup}.${ov.fieldPath}:`, r.status, r.text.slice(0, 300));
  }
}

main().catch((e) => warn(e?.message || e));

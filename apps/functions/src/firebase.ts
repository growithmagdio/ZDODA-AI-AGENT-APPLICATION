import { initializeApp, getApps, cert, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getStorage } from 'firebase-admin/storage';
import { MemoryFirestore } from './lib/memory-firestore.js';
import { LocalBucket } from './lib/local-bucket.js';
import { SupabaseBucket } from './lib/supabase-bucket.js';

/** Service account JSON for hosts outside Google Cloud (Vercel, Render…). Accepts raw JSON or base64. */
function serviceAccount(): Record<string, string> | null {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT || '').trim();
  if (!raw) return null;
  const json = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
  const sa = JSON.parse(json);
  if (sa.private_key) sa.private_key = String(sa.private_key).replace(/\\n/g, '\n');
  return sa;
}

let app: App;
function adminApp(): App {
  if (!app) {
    const sa = serviceAccount();
    app =
      getApps()[0] ||
      (sa
        ? initializeApp({
            credential: cert(sa as any),
            projectId: sa.project_id,
            storageBucket: process.env.FIREBASE_STORAGE_BUCKET || `${sa.project_id}.firebasestorage.app`,
          })
        : process.env.FIREBASE_CONFIG
        ? initializeApp() // Cloud Functions provides project + bucket via FIREBASE_CONFIG
        : initializeApp({
            projectId: process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'demo-zdoda',
            storageBucket:
              process.env.FIREBASE_STORAGE_BUCKET ||
              `${process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'demo-zdoda'}.appspot.com`,
          }));
  }
  return app;
}

let firestore: Firestore | undefined;
export function db(): Firestore {
  if (!firestore) {
    if (process.env.FIRESTORE_MODE === 'memory') {
      // Local dev/tests without the Java-based Firestore emulator. Never used in production.
      if (process.env.NODE_ENV === 'production') throw new Error('FIRESTORE_MODE=memory is not allowed in production');
      firestore = new MemoryFirestore(process.env.FIRESTORE_MEMORY_FILE || undefined) as unknown as Firestore;
    } else {
      firestore = getFirestore(adminApp());
      firestore.settings({ ignoreUndefinedProperties: true });
    }
  }
  return firestore;
}
export const auth = () => getAuth(adminApp());
let localBucket: LocalBucket | undefined;
const supabaseBuckets = new Map<string, SupabaseBucket>();
/**
 * Where files live:
 *  - supabase → Supabase Storage (free plan; used when SUPABASE_URL is set)
 *  - local    → a folder on disk (dev/tests)
 *  - firebase → Firebase/Cloud Storage (needs the Blaze plan for new projects)
 */
export const storageMode = (): 'local' | 'supabase' | 'firebase' => {
  const m = process.env.STORAGE_MODE;
  if (m === 'local' || m === 'supabase' || m === 'firebase') return m;
  return process.env.SUPABASE_URL ? 'supabase' : 'firebase';
};
type Bucket = ReturnType<ReturnType<typeof getStorage>['bucket']>;
function supabase(name: string, isPublic: boolean) {
  let b = supabaseBuckets.get(name);
  if (!b) supabaseBuckets.set(name, (b = new SupabaseBucket(name, isPublic)));
  return b;
}
/** Private files (knowledge uploads). */
export const bucket = (): Bucket => {
  const mode = storageMode();
  if (mode === 'local') {
    localBucket ??= new LocalBucket(process.env.STORAGE_LOCAL_DIR || '.emulator-data/storage');
    return localBucket as any;
  }
  if (mode === 'supabase') return supabase(process.env.SUPABASE_BUCKET || 'zdoda-private', false) as any;
  return getStorage(adminApp()).bucket();
};
/** Public files (widget images). Same bucket as private files except on Supabase. */
export const publicBucket = (): Bucket =>
  storageMode() === 'supabase' ? (supabase(process.env.SUPABASE_PUBLIC_BUCKET || 'zdoda-public', true) as any) : bucket();
export const isEmulator = () =>
  Boolean(process.env.FUNCTIONS_EMULATOR || process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST);

/** Firestore path helpers. Every tenant document lives under workspaces/{wsId}. */
export const paths = {
  workspace: (ws: string) => db().collection('workspaces').doc(ws),
  agents: (ws: string) => db().collection('workspaces').doc(ws).collection('agents'),
  sources: (ws: string) => db().collection('workspaces').doc(ws).collection('knowledgeSources'),
  chunks: (ws: string) => db().collection('workspaces').doc(ws).collection('knowledgeChunks'),
  widgets: (ws: string) => db().collection('workspaces').doc(ws).collection('widgets'),
  conversations: (ws: string) => db().collection('workspaces').doc(ws).collection('conversations'),
  messages: (ws: string, conv: string) =>
    db().collection('workspaces').doc(ws).collection('conversations').doc(conv).collection('messages'),
  phoneNumbers: (ws: string) => db().collection('workspaces').doc(ws).collection('phoneNumbers'),
  tools: (ws: string) => db().collection('workspaces').doc(ws).collection('tools'),
  campaigns: (ws: string) => db().collection('workspaces').doc(ws).collection('campaigns'),
  campaignContacts: (ws: string, c: string) => db().collection('workspaces').doc(ws).collection('campaigns').doc(c).collection('contacts'),
  agentVersions: (ws: string, a: string) => db().collection('workspaces').doc(ws).collection('agents').doc(a).collection('versions'),
  apiKeys: () => db().collection('apiKeys'),
  numberIndex: () => db().collection('phoneNumberIndex'),
  whatsappIndex: () => db().collection('whatsappIndex'),
  platform: () => db().collection('platform'),
  leads: (ws: string) => db().collection('workspaces').doc(ws).collection('leads'),
  integrations: (ws: string) => db().collection('workspaces').doc(ws).collection('integrations'),
  usage: (ws: string) => db().collection('workspaces').doc(ws).collection('usage'),
  audit: (ws: string) => db().collection('workspaces').doc(ws).collection('auditLog'),
  // Server-only secrets (never readable by clients — see firestore.rules)
  secrets: (ws: string) => db().collection('workspaceSecrets').doc(ws).collection('items'),
  memberships: () => db().collection('memberships'),
  membership: (ws: string, uid: string) => db().collection('memberships').doc(`${ws}_${uid}`),
  users: () => db().collection('users'),
  invites: () => db().collection('invites'),
  widgetKeys: () => db().collection('widgetKeys'),
};

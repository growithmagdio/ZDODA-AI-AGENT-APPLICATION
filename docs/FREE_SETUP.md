# Free setup (no card needed)

Everything runs on free plans. The website and the API both deploy from GitHub to **one Vercel project**.

| Part | Service (free plan) | Limit |
|---|---|---|
| Website + API | Vercel Hobby | Non-commercial use only. Move to Vercel Pro or Cloudflare when you charge customers |
| Login + database | Firebase Spark | ~50k reads / 20k writes per day |
| File uploads, call recordings | Supabase Storage | 1 GB |
| Scheduled jobs | Vercel Cron (daily) + cron-job.org (every minute) | — |
| AI answers + knowledge search | Gemini API (Google AI Studio) | Rate-limited |
| Voice engine | LiveKit Cloud Build plan | 1 agent, 1,000 agent minutes/month |
| Speech / voices | Deepgram ($200 credit), ElevenLabs free tier | Credits / 10k characters a month |

Not free: buying phone numbers and phone-call minutes (Twilio). Browser voice calls are free within the limits above.

## 1. Firebase key (2 min)
1. Firebase Console → ⚙️ Project settings → **Service accounts** → **Generate new private key** → **Generate key**.
2. A `.json` file downloads. Keep it private.

## 2. Supabase Storage (3 min)
1. supabase.com → **New project** (free) → any name, any region → create.
2. Project → **Settings → API Keys** → copy the **Project URL** and the **secret** (or `service_role`) key.
3. Optional, for call recordings: **Storage → S3 configuration** → **New access key** → copy the access key ID, secret and region.

The app creates its buckets (`zdoda-private`, `zdoda-public`, `zdoda-recordings`) by itself.

## 3. Gemini key (1 min)
1. aistudio.google.com → **Get API key** → **Create API key** → copy.

## 4. Vercel environment variables
Vercel → project **zdoda-ai-agent-application** → Settings → **Environment Variables** → add (Production + Preview):

| Name | Value |
|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | Whole contents of the `.json` from step 1 (mark **Sensitive**) |
| `SUPABASE_URL` | Project URL from step 2 |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret key from step 2 (Sensitive) |
| `GEMINI_API_KEY` | Key from step 3 (Sensitive) |
| `WEB_APP_URL` | `https://zdoda-ai-agent-application.vercel.app` (or your domain) |
| `SUPERADMIN_EMAILS` | Your login email |
| `ENCRYPTION_KEY` | 64 hex characters (`openssl rand -hex 32`) — Sensitive |
| `CRON_SECRET` | Any long random text |
| Optional: `SUPABASE_S3_ACCESS_KEY_ID`, `SUPABASE_S3_SECRET_ACCESS_KEY`, `SUPABASE_S3_REGION` | From step 2.3 (call recordings) |

Then Deployments → latest → ⋯ → **Redeploy**. The build also deploys the Firestore security rules and indexes (look for `[sync-firestore]` in the build log).

## 5. Every-minute jobs (campaigns + indexing safety net)
1. cron-job.org → sign up free → **Create cronjob**.
2. URL: `https://zdoda-ai-agent-application.vercel.app/api/v1/cron/minute`
3. Schedule: every minute.
4. Advanced → Headers → `Authorization` = `Bearer <your CRON_SECRET>` → **Create**.

The daily website re-sync runs on Vercel Cron by itself.

## 6. Voice (optional)
1. cloud.livekit.io → new project (free Build plan) → Settings → Keys → copy URL, API key, API secret.
2. deepgram.com → API key. elevenlabs.io → API key.
3. Add to Vercel: `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `VOICE_WORKER_SECRET` (any long random text) → Redeploy.
4. Deploy the voice worker to LiveKit Cloud: see `apps/voice/README.md` → "Deploy free on LiveKit Cloud".

## Moving off the free plan later
- **Vercel Pro** ($20/month) when you start charging customers.
- Or switch to the Firebase **Blaze** setup (`.github/workflows/deploy.yml`, docs/CREDENTIALS.md). The same code runs there.

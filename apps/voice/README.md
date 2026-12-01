# Zdoda Voice Engine (worker)

Answers browser voice calls and phone calls for every Zdoda agent. Built on open-source **LiveKit Agents**:

`caller audio → Silero VAD → Deepgram STT → turn detector → LLM (Claude / GPT / Gemini) → ElevenLabs / Cartesia TTS → caller`

- Barge-in: the agent stops talking as soon as the caller speaks.
- Knowledge base: before each reply the worker asks the Zdoda API for matching passages.
- Tools: end call, transfer to a human (SIP REFER), plus every tool defined in the dashboard (Calendar, Sheets, GHL, API, MCP), executed by the API.
- Transcript, recording, summary, voice-minute usage and quotas are handled by the API (`/api/v1/voice-worker/*`).

## Run locally

```bash
cd apps/voice
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # fill in LiveKit, Deepgram, a voice and an LLM key
python -m zdoda_voice.agent download-files
python -m zdoda_voice.agent dev
```

## Deploy free on LiveKit Cloud (recommended)

LiveKit Cloud's free **Build** plan hosts one agent with 1,000 agent minutes a month — no card needed.
LiveKit injects `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` itself.

1. Install the LiveKit CLI (Windows: `winget install LiveKit.LiveKitCLI`, Mac: `brew install livekit-cli`) → `lk cloud auth`.
2. Create `apps/voice/secrets.env` (never commit it):
   ```
   ZDODA_API_URL=https://zdoda-ai-agent-application.vercel.app
   VOICE_WORKER_SECRET=<same value as in Vercel>
   DEEPGRAM_API_KEY=...
   ELEVEN_API_KEY=...        # or CARTESIA_API_KEY
   GEMINI_API_KEY=...        # or ANTHROPIC_API_KEY / OPENAI_API_KEY
   ```
3. `cd apps/voice && lk agent create --secrets-file=secrets.env` (first time; builds from the Dockerfile).
4. Later updates: `lk agent deploy`. Change keys: `lk agent update-secrets --secrets-file=secrets.env --overwrite`.

## Deploy on Google Cloud Run (paid, Firebase Blaze setup)

```bash
gcloud run deploy zdoda-voice --source apps/voice --region us-central1 \
  --min-instances 1 --no-cpu-throttling --cpu 2 --memory 4Gi --no-allow-unauthenticated \
  --set-env-vars ZDODA_API_URL=https://app.zdoda.com \
  --set-secrets LIVEKIT_URL=LIVEKIT_URL:latest,LIVEKIT_API_KEY=LIVEKIT_API_KEY:latest,LIVEKIT_API_SECRET=LIVEKIT_API_SECRET:latest,VOICE_WORKER_SECRET=VOICE_WORKER_SECRET:latest,DEEPGRAM_API_KEY=DEEPGRAM_API_KEY:latest,ELEVEN_API_KEY=ELEVENLABS_API_KEY:latest,ANTHROPIC_API_KEY=ANTHROPIC_API_KEY:latest
```

The worker connects out to LiveKit, so it needs no public URL. One instance handles several calls at once; add instances as call volume grows.

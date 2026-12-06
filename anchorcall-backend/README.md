<div align="center">

# 🛡️ AnchorCall Backend

**A real-time, five-layer defense pipeline that protects families from AI voice-clone and digital-arrest scam calls.**

Built for the Quad Hackathon · Node.js · TypeScript · Express · WebSocket · Server-Sent Events · Valkey · Gemini Live

[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-4.x-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![Valkey](https://img.shields.io/badge/Valkey-9.x-5B21B6)](https://valkey.io/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

</div>

---

## Why AnchorCall?

Scammers now clone a relative's voice with a few seconds of audio, spoof the real saved phone number, and create a panic scenario — an accident, an arrest, a hospital emergency — to force an instant UPI transfer. Existing call blockers fail because the number is genuinely the family member's and the voice sounds right.

AnchorCall assumes the caller **might** be an attacker and verifies reality through independent channels before money can move. The backend runs a five-layer pipeline in real time and returns a clear directive to the family app: **safe, verify, or blocked**.

## The five-layer pipeline

| Layer | Name | What it does |
| --- | --- | --- |
| **L1** | Context & Call-Graph Triage | Checks caller identity, VoIP/spoofing signals, call time, saved-contact status, and mid-call UPI activity. |
| **L2** | Coercion & Panic Engine | Detects urgency, secrecy, authority impersonation, isolation, and payment pressure in the transcript. Gemini Live adds an optional semantic risk signal. |
| **L3** | Acoustic & Profile Consistency | Compares claimed language/region, speech context, and acoustic profile against the family vault; flags identity-context mismatches. |
| **L4A** | Truth-Ping (Out-of-Band 2FA) | Silently pings the real relative on a separate channel and asks the guardian to confirm: *I am safe — it's a scam* or *It is really me*. |
| **L4B** | Offline Memory Challenge Fallback | If the guardian is unreachable, asks a private family memory question only the real relative could answer, and watches for dodging or anger. |
| **L5** | Circuit-Breaker & Money Lock | Blocks UPI attempts with **HTTP 423 Locked**, offers a one-tap AI decoy handover, and generates a 1930 / NCRP / Chakshu cybercrime dossier. |

> Genuine emergencies can **backtrack to verified-safe** with zero false-alarm penalty when the guardian or memory challenge confirms identity.

## Architecture

```text
┌──────────────────┐        REST + WebSocket + SSE         ┌─────────────────────────┐
│  AnchorCall app   │  ◄──────────────────────────────────►  │  Express + ws server     │
│  (Expo / web)     │                                        │  src/server.ts           │
└──────────────────┘                                        └────────────┬────────────┘
                                                                         │
                                                             ┌───────────▼───────────┐
                                                             │  PipelineOrchestrator  │
                                                             │  session state machine │
                                                             └───────────┬───────────┘
                                                                         │
                    ┌──────────┬──────────┬──────────────┬───────────────┼─────────────┐
                    ▼          ▼          ▼              ▼               ▼             ▼
                   L1         L2         L3            L4A/L4B           L5        Gemini Live
               call-graph  coercion   consistency    guardian ping    UPI lock     (optional)
                 triage     engine      checks       memory check     + dossier
                    │          │          │              │               │
                    └──────────┴──────────┴──────────────┴───────────────┘
                                                                         │
                                                              ┌──────────▼──────────┐
                                                              │ Valkey (pub/sub,    │
                                                              │ TTL locks, vault)   │
                                                              └─────────────────────┘
```

The pipeline is **fault-tolerant by design**: if Valkey or Gemini is unavailable, the API gracefully falls back to the bundled synthetic fixtures and deterministic text pipeline, so the demo always works.

## Quick start

### Prerequisites

- Node.js **20+** (22 recommended)
- Docker Desktop (for Valkey)
- Optional: a Gemini API key for live audio reasoning

### Run locally

```bash
git clone https://github.com/Fahad-200/anchorcall-backend.git
cd anchorcall-backend

# 1. Start Valkey (Redis-compatible)
docker compose up -d

# 2. Configure environment
cp .env.example .env        # Windows: Copy-Item .env.example .env
# add GEMINI_API_KEY if you have one

# 3. Install and run
npm install
npm run dev
```

Open **http://localhost:4000** for the live status page and **http://localhost:4000/api/health** for the health check.

### Single-origin Expo app and ngrok

The Expo web export is built into the sibling `anchorcall-app/dist` directory and served by Express on port 4000. From this folder, `npm.cmd run start:ngrok` checks both TypeScript projects, exports the web app, and starts the backend. Then run `ngrok http 4000` in a second terminal. The same HTTPS URL serves `/parent`, `/guardian`, `/api/*`, `/demo-audio/*`, and the parent/guardian WebSocket channels. See the app [README](../anchorcall-app/README.md) for ngrok account and authtoken setup.

> The text-scenario demo works without a Gemini key or Valkey. Valkey enables guardian pub/sub, TTL locks, and scenario caching; Gemini enables live audio semantic reasoning.

## API reference

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/` | Human-friendly live status page |
| `GET` | `/api/health` | Service, Gemini, and Valkey status |
| `GET` | `/api/vault` | Synthetic family vault + scenario catalogue |
| `GET` | `/api/scenarios` | Sanitized public scenarios and trusted relatives |
| `GET` | `/api/audio/provenance` | AnchorMark fixture integrity manifest (SHA-256) |
| `POST` | `/api/demo/scenarios/:scenarioId/start` | One-call demo: creates a session and drives the scenario |
| `POST` | `/api/sessions` | Create a live protection session |
| `GET` | `/api/sessions/:id` | Full session snapshot |
| `POST` | `/api/sessions/:id/simulate/:scenarioId` | Start an automated synthetic scenario |
| `POST` | `/api/sessions/:id/utterance` | Inject caller/victim transcript turns |
| `PATCH` | `/api/sessions/:id/faults` | Toggle L1/L3/L4A fault injection for resilience demos |
| `POST` | `/api/sessions/:id/events/upi-opened` | Notify the pipeline that a UPI app was opened mid-call |
| `POST` | `/api/sessions/:id/guardian-reply` | Guardian confirms safe / real identity |
| `POST` | `/api/sessions/:id/memory-answer` | Submit the caller's private memory answer |
| `POST` | `/api/sessions/:id/decoy/activate` | Activate the 1-tap AI decoy handover |
| `POST` | `/api/sessions/:id/upi/attempt` | Try a UPI transfer — returns **423 Locked** when risk is active |
| `GET` | `/api/sessions/:id/report` | 1930 / NCRP / Chakshu cybercrime dossier |
| `GET` | `/api/sessions/:id/ui` | Versioned generative-UI card set |
| `GET` | `/api/sessions/:id/events` | Live SSE stream of session + card updates |

### WebSocket

```text
ws://<host>/ws?sessionId=<SESSION_ID>&role=parent|guardian
```

Frame types: `AUDIO_PCM_16K`, `TEXT_UTTERANCE` (`speaker: CALLER | VICTIM`), `GUARDIAN_REPLY` (`decision: I_AM_SAFE_SCAM | IT_IS_REALLY_ME`).

### Try a demo scenario in one call

```bash
curl -X POST http://localhost:4000/api/demo/scenarios/scam_voice_clone/start \
  -H "Content-Type: application/json" \
  -d "{\"connectGemini\": false, \"streamAudio\": false}"
```

## Bundled demo scenarios

| ID | Scenario | Expected outcome |
| --- | --- | --- |
| `scam_voice_clone` | AI voice-clone accident + police handover | Intercepted via L4A Truth-Ping |
| `scam_hard_mode` | Hacked SIM + flawless clone + offline guardian | Intercepted via L4B memory + L5 decoy |
| `genuine_emergency` | Real family emergency | Backtracked, verified safe |
| `scam_calm_handover` | Calm hospital-doctor handover scam | Intercepted via L2 + L4 |
| `regional_language_mismatch` | Familiar Bengaluru call, Hindi-only emergency handover | Language-context cue + identity check |

Each scenario ships with a synthetic MP3 fixture and an **AnchorMark** SHA-256 provenance entry in `public/demo-audio/manifest.json`.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4000` | HTTP/WebSocket port |
| `HOST` | `0.0.0.0` | Bind address |
| `FRONTEND_ORIGIN` | `*` | CORS origin |
| `GEMINI_API_KEY` | — | Enables Gemini Live reasoning |
| `GEMINI_LIVE_MODEL` | `gemini-4-live` | Primary live model |
| `GEMINI_FALLBACK_MODEL` | `gemini-3.8-live` | Fallback live model |
| `VALKEY_URL` | `redis://127.0.0.1:6379` | Valkey connection |
| `L4A_TRUTH_PING_TIMEOUT_MS` | `5000` | L4A → L4B watchdog |
| `L5_UPI_COOLDOWN_SECONDS` | `120` | UPI lock TTL |
| `MURF_API_KEY` | — | Optional: regenerate synthetic caller audio |
| `MURF_STREAM_URL` | Murf India endpoint | Audio generation endpoint |
| `MURF_SCAMMER_VOICE_ID` | `Abhinav` | Synthetic scammer voice |

## Project structure

```text
anchorcall-backend/
├── data/
│   └── syntheticData.json          # Family vault, scenarios, lexicon, dossier template
├── public/
│   ├── index.html                  # Live status landing page
│   └── demo-audio/                 # Synthetic scenario audio + AnchorMark manifest
├── scripts/
│   └── seed-and-generate-audio.ts  # Optional Murf fixture generator + Valkey seeding
├── src/
│   ├── server.ts                   # REST, SSE, WebSocket, bootstrapping
│   ├── data/familyVault.ts         # Typed synthetic family profiles
│   ├── engine/pipelineOrchestrator.ts
│   ├── layers/                     # L1–L5 implementations
│   ├── prompts/systemPrompt.ts
│   ├── services/                   # Gemini Live + Valkey
│   └── types/pipeline.ts
├── docker-compose.yml              # Valkey (+ optional admin UI)
├── valkey.conf
└── .env.example
```

## Scripts

```bash
npm run dev        # Watch mode
npm start          # Start the server
npm run typecheck  # Strict TypeScript check
npm run seed:audio # Regenerate synthetic MP3s (needs MURF_API_KEY)
```

## Live tunnel with ngrok

```bash
# terminal 1
npm run dev

# terminal 2 (after installing ngrok and adding your authtoken)
ngrok config add-authtoken <YOUR_TOKEN>
ngrok http 4000
```

Use the generated HTTPS URL as `EXPO_PUBLIC_API_BASE` in the companion app and set `PUBLIC_BASE_URL` to the same URL where needed. Do **not** expose Valkey publicly — keep it on `127.0.0.1`.

## Safety & ethics

- All family profiles, phone numbers, bank details, and call scripts are **synthetic demo data**.
- Private memory answers are redacted from every public API response and SSE stream.
- AnchorCall is a **hackathon prototype**, not a production fraud detector or a substitute for reporting to 1930 / cybercrime.gov.in.
- No real payments are initiated; UPI blocking is simulated at the session-state level.
- Never commit `.env` or API keys. The included `.gitignore` already excludes them.

## Deployment

Any Node.js host works (Render, Railway, Fly.io, a VM):

1. Set the environment variables from `.env.example`.
2. Run `npm install && npm start`.
3. Point a managed Valkey/Redis instance at `VALKEY_URL` (optional for the text demo).
4. Health-check `/api/health`.

## License

[MIT](LICENSE) © 2026 Fahad

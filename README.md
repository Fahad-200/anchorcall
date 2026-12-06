# AnchorCall — Family Call Scam Protection for Voice Cloning

<!-- Badges: license and verified stack -->
[![MIT License](https://img.shields.io/badge/license-MIT-526d58.svg)](anchorcall-backend/LICENSE)
![Expo SDK 58](https://img.shields.io/badge/Expo-SDK%2058-4630eb.svg)
![React Native 0.88](https://img.shields.io/badge/React%20Native-0.88-087ea4.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6.svg)

> **TL;DR (Answer-First Summary):** AnchorCall is a responsive Expo web and Android demonstration that helps families pause urgent calls claiming to be from a relative. A Node.js and Express pipeline combines caller-context checks, coercion-language signals, optional Gemini Live speech analysis, a guardian truth ping, an offline family-memory check, and a simulated UPI safety lock. Its differentiator is a family verification flow with a calm parent screen and separate guardian response; caller ID and voice signals are treated as clues, not proof of identity.

![AnchorCall family-call safety flow from caller check through guardian verification, memory fallback, and simulated payment pause](docs/anchorcall-flow.svg)

*The app pauses a pressured decision while the caller is checked through a separate family channel; every identity and scenario is synthetic.*

**Quick links:** [Problem](#1-what-problem-does-anchorcall-solve) · [Architecture](#2-how-anchorcall-works-core-paradigm-shift) · [Local setup](#6-quick-start--local-setup-step-by-step) · [API and sockets](#7-api--real-time-websocket-reference) · [Scope and limitations](#9-scope-transparency-live-vs-simulated-components) · [FAQ](#10-frequently-asked-questions-faq)

There is no maintained public demo URL. Follow [Quick Start](#6-quick-start--local-setup-step-by-step) to run the app locally or expose the single-origin build through your own ngrok tunnel.

---

## Table of Contents

- [1. What Problem Does AnchorCall Solve?](#1-what-problem-does-anchorcall-solve)
- [2. How AnchorCall Works (Core Paradigm Shift)](#2-how-anchorcall-works-core-paradigm-shift)
- [3. Key Features & End-User Experience](#3-key-features--end-user-experience)
- [4. Technology Stack & Architectural Decisions](#4-technology-stack--architectural-decisions)
- [5. Project Structure](#5-project-structure)
- [6. Quick Start & Local Setup (Step-by-Step)](#6-quick-start--local-setup-step-by-step)
- [7. API & Real-Time WebSocket Reference](#7-api--real-time-websocket-reference)
- [8. Verification, Testing & Edge-Case Scenarios](#8-verification-testing--edge-case-scenarios)
- [9. Scope Transparency: Live vs. Simulated Components](#9-scope-transparency-live-vs-simulated-components)
- [10. Frequently Asked Questions (FAQ)](#10-frequently-asked-questions-faq)
- [11. Roadmap & Future Production Enhancements](#11-roadmap--future-production-enhancements)
- [12. License & Acknowledgments](#12-license--acknowledgments)

---

## 1. What Problem Does AnchorCall Solve?

AnchorCall addresses the moment when a caller uses a claimed family emergency, urgency, secrecy, or voice imitation to pressure someone into sending money before they can verify the story. It is designed for a person receiving the call and a trusted relative who can check the claim from another device.

- **Direct Problem Statement:** A familiar voice or caller ID can be imitated, while a caller may add an accident, police, hospital, or payment story to make the recipient act quickly. AnchorCall creates a short family verification step and demonstrates a payment pause while that check is unresolved.
- **Why Existing Signals Fail in this scenario:**
  - Caller ID can be spoofed or come through an unverified VoIP route; metadata alone cannot authenticate a person.
  - A convincing voice sample does not establish that the person is safe or that a money request is genuine.
  - A one-shot classifier can miss a scam that changes tactics or overreact to an unusual but genuine emergency.
  - A warning that leaves the recipient alone with a countdown does not create a trusted way to verify the caller.
- **Target User Constraints:**
  - The recipient may be frightened, using a small phone screen, or unfamiliar with technical fraud terms.
  - The relative may be offline, so the design includes a private-memory fallback.
  - The phone may be on a flaky network; live status and reconnect behavior must be understandable.
  - A regional language or accent mismatch is a weak context signal only, never sufficient proof of fraud or identity.
  - The primary flow uses large touch targets, accessible status announcements, reduced-motion handling, and light/dark themes.

---

## 2. How AnchorCall Works (Core Paradigm Shift)

AnchorCall treats an urgent call as a reason to verify with family through a separate channel, not as a verdict from one voice or caller-ID signal. The parent view stays calm while a guardian can answer a truth ping; if the guardian does not respond, the app offers a private-memory challenge.

### System Architecture Diagram

~~~mermaid
flowchart LR
  Caller[Caller audio or synthetic scenario] --> Parent[Expo parent screen]
  Parent -->|PCM16 mono 16 kHz over WebSocket| API[Express API and real-time server]
  API --> L1[L1 call context]
  L1 --> L2[L2 urgency and coercion language]
  L2 --> L3[L3 profile and consistency signals]
  L3 --> Gemini[Gemini Live when configured]
  L2 -->|verification trigger| Ping[Guardian truth ping]
  Gemini -->|tool signals| Ping
  Ping -->|WebSocket and Valkey Pub/Sub| Guardian[Expo guardian screen]
  Ping -->|timeout| Memory[L4B private-memory fallback]
  Guardian -->|guardian reply| Gate[L5 payment safety gate]
  Memory -->|answer verdict| Gate
  Gate -->|HTTP 423 during verification or cooldown| Parent
  API -->|SSE session and card updates| Parent
  Murf[Murf grounding speech, optional] --> API
~~~

The exported Expo web app is served from the same Express origin on port 4000 for a one-tunnel demo. In local development, Expo can run separately on port 8081 and call the backend on port 4000.

1. The parent screen creates a session or starts one of the synthetic call scenarios.
2. Caller audio can reach the backend as resampled PCM16 mono at 16 kHz; deterministic transcript scenarios remain available when live audio is unavailable.
3. The pipeline evaluates call metadata, coercive language, and family-profile context. Gemini Live can add speech and tool-call signals when its backend key is configured.
4. A truth ping goes to the guardian channel. If the guardian does not answer before the configured timeout, a private-memory challenge is shown to the parent.
5. The server returns a simulated payment verdict; HTTP 423 represents a safety pause. The project does not initiate a real UPI transaction.

### Defense / Processing Pipeline Breakdown

| Stage | Trigger & timing | Mechanism / AI role | Fallback / resilience |
| --- | --- | --- | --- |
| L1 — Context & Call-Graph Triage | Session creation and caller metadata | Saved-contact mismatch, VoIP flag, call hour, and payment-app context contribute risk signals. | Metadata is context, not identity proof; other stages continue if this layer is bypassed in a demo scenario. |
| L2 — Coercion & Panic Engine | Caller/victim transcript; Gemini tool signal when available | Pattern checks for crisis claims, urgency, secrecy, money requests, and victim distress. Multiple markers can trigger verification. | Transcript scenarios exercise the same deterministic pipeline without a live microphone or Gemini connection. |
| L3 — Acoustic & Profile Consistency | Transcript/profile updates | Compares available family context and language/region clues; Gemini may report additional layer signals. | Regional and accent evidence is weak and must not independently label a caller as fraudulent. |
| L4A — Guardian Truth Ping | L2/Gemini escalation | Sends a ping to connected guardian WebSockets and Valkey Pub/Sub; the ping has an expiry. | A reconnecting guardian receives the still-pending ping again. |
| L4B — Private-Memory Fallback | L4A timeout | Asks the parent to compare the caller's answer with a server-side family challenge. | Challenge answers are kept out of public scenario responses; a wrong or evasive answer does not unlock the safety gate. |
| L5 — Safety Gate & Decoy Handover | Scam decision, unresolved verification, or user takeover | Maintains an in-memory verdict and Valkey cooldown key; can switch a connected Gemini session to a decoy prompt. | Deterministic UI guidance remains available without Gemini; lock lookups have bounded timeouts. |

For implementation detail, see [Architecture notes](docs/architecture.md), [API reference](docs/api-reference.md), and the [backend system specification](anchorcall_complete_backend_ai_system_specification.md) with the [pipeline implementation notes](anchorcall_complete_backend_pipeline_implementation.md).

---

## 3. Key Features & End-User Experience

The parent and guardian routes provide a compact family verification experience, while the backend supplies the session and safety state that drives it. Presenter-only scenario controls are hidden unless /parent?demo=1 is opened or the AnchorCall mark is tapped three times.

| Capability | End-user benefit | Under-the-hood implementation |
| --- | --- | --- |
| Calm parent call screen | Shows call state, a family check, or a clear safety action without displaying raw risk JSON. | Expo React Native UI; state arrives through REST and SSE. |
| Separate guardian screen | Lets a trusted relative answer from another device without asking the parent to read a code aloud. | /guardian route over a reconnecting WebSocket channel. |
| Live browser audio | Streams microphone audio when the browser has a secure context and permission. | Web Audio, PCM16 mono at 16 kHz input, and 24 kHz Gemini output chunks. |
| Synthetic call scenarios | Demonstrates voice-clone, hard-mode, genuine-emergency, calm-handover, and regional-context cases. | Synthetic JSON profiles and five committed MP3 fixtures. |
| Memory-check fallback | Keeps a verification path available when the guardian does not reply. | L4B challenge answers remain server-side; only the question is sent to the parent. |
| Simulated UPI pause | Demonstrates a payment lock and cooldown without moving money. | REST payment verdict; HTTP 423 for an active verification/cooldown. |
| Grounding voice | Offers a calm spoken message where available. | Server-side Murf request with a four-second client bound and browser speech fallback. |
| Responsive theme and accessibility | Supports phone and laptop layouts, light/dark theme, visible focus, live status, and reduced motion. | StyleSheet.create(), shared src/theme.ts, React Context, and platform-aware styles. |
| Closed generative-card registry | An unknown card name does not execute dynamic markup or crash the entire view. | Typed component switch with a per-card error boundary in src/cards.tsx. |

### Visual Walkthrough / Screenshots

The checked-in visual is an explanatory flow diagram, not a screenshot of a running browser. No UI screenshots or hosted demo are committed; launch /parent and /guardian using the local instructions below to inspect the actual screens.

![Text-backed AnchorCall flow diagram linking the parent, Express pipeline, guardian check, memory fallback, and payment gate](docs/anchorcall-flow.svg)

*The diagram summarizes the implemented routes and fallback path; it does not represent a live deployment or a real transaction.*

---

## 4. Technology Stack & Architectural Decisions

The frontend is Expo with React Native for web and Android; the backend is a separate strict-TypeScript Node.js service that also serves the exported web bundle. Keeping the current stack avoids introducing a second frontend framework or a new client state library.

| Component | Technology | Exact role | Engineering trade-off |
| --- | --- | --- | --- |
| App shell | Expo SDK ~58.0.0, React Native 0.88.0, React 19.3.1 | Web, responsive UI, Android target, and platform APIs. | Expo Metro output is used for web; native-device behavior still needs a device/EAS build check. |
| Web/PWA | Metro output single, React Native Web ^0.21.0 | Exports the single HTML app served by Express; configured for standalone display. | One backend origin simplifies a tunnel demo; local Expo development can still use a separate origin. |
| Frontend state | React Context, AsyncStorage 2.2.0, sessionStorage on web | Holds session, theme, and live UI state without Redux or a query cache. | Requests and SSE lifecycles are managed directly, so retry and cleanup behavior is explicit. |
| Live frontend events | Web EventSource, react-native-sse ^1.2.1, browser WebSocket | Receives session updates, guardian pings, and audio chunks. | WebSocket is used for real-time audio and guardian replies; SSE carries session/card snapshots. |
| Backend API | Node.js >=20, Express ^4.21.2, strict TypeScript | REST routes, SSE, static Expo serving, and WebSocket upgrades. | Express 4 async handlers are wrapped so rejected promises reach JSON error middleware. |
| Live speech | @google/genai ^1.46.0 Gemini Live API | Optional speech/transcript events, tool signals, and decoy audio. | Requires backend GEMINI_API_KEY; deterministic scenarios remain the demo fallback. |
| Shared state and messaging | Valkey 9.2-alpine, ioredis ^5.4.2 | Guardian Pub/Sub, UPI cooldown keys, session telemetry, and dossier/session retention. | Commands are time-bounded; demo can continue in memory when Valkey is unavailable. |
| Grounding speech | Murf Falcon 2.1 streaming endpoint | Optional server-proxied short safety messages; synthetic MP3s are separate committed fixtures. | Murf credentials stay on the backend; browser speech is the fallback. |
| Validation and transport | Zod ^3.24.2, ws ^8.18.0 | Validates API payloads and handles WebSocket frames. | Invalid HTTP inputs return normalized JSON instead of an Express HTML page. |

The frontend intentionally uses StyleSheet.create() and a theme module. No Tailwind, styled-components, Redux, Zustand, or TanStack Query is part of the app package.

---

## 5. Project Structure

The repository contains one Expo client, one Express/Valkey/Gemini backend, and repository documentation. The API route table and system behavior are summarized in docs/ and verified against source declarations.

~~~text
.
├── README.md                         # Project overview, setup, API, and scope
├── llms.txt                          # Short index for coding/search agents
├── docs/
│   ├── anchorcall-flow.svg           # Accessible product-flow diagram
│   ├── architecture.md               # Implemented component and pipeline architecture
│   └── api-reference.md              # REST, SSE, and WebSocket contract
├── anchorcall-app/
│   ├── App.tsx                       # Parent and guardian routes and screens
│   ├── app.json                      # Expo, Metro single-output, PWA, Android config
│   ├── eas.json                      # EAS build profiles
│   ├── package.json                  # Expo dependencies and client scripts
│   └── src/
│       ├── api.ts                    # Bounded safe fetch and WebSocket URL helpers
│       ├── AudioControl.tsx          # Web microphone, PCM and audio playback
│       ├── cards.tsx                 # Closed generative-card registry and boundaries
│       ├── motion.tsx                # Shared motion helpers
│       ├── SessionContext.tsx        # Session, SSE reconnect, and client state
│       ├── theme.ts                  # Light/dark tokens and theme context
│       └── uiTypes.ts                # Shared session and card types
└── anchorcall-backend/
    ├── .env.example                 # Backend variable names and safe defaults
    ├── docker-compose.yml            # Local Valkey service
    ├── data/syntheticData.json      # Synthetic scenario and family fixtures
    ├── public/demo-audio/            # Five synthetic MP3s and SHA-256 manifest
    ├── scripts/seed-and-generate-audio.ts # Optional Valkey/Murf fixture utility
    ├── src/
    │   ├── server.ts                 # REST, SSE, static serving, WebSocket routes
    │   ├── engine/pipelineOrchestrator.ts # Session lifecycle and stage coordination
    │   ├── layers/                   # L1–L5 checks and payment cooldown logic
    │   ├── services/                 # Gemini Live and Valkey adapters
    │   ├── data/familyVault.ts       # Synthetic profiles and deterministic scenarios
    │   ├── prompts/systemPrompt.ts   # Gemini system instructions and tool declarations
    │   └── types/pipeline.ts         # Backend domain and transport types
    ├── valkey.conf                   # Local Valkey settings
    └── LICENSE                       # MIT License
~~~

---

## 6. Quick Start & Local Setup (Step-by-Step)

Run Valkey and Express on port 4000, then either run Expo web separately on port 8081 or build the web bundle for same-origin serving. Live Gemini analysis and Murf speech need backend credentials; deterministic call scenarios do not require Murf.

### Prerequisites

- Node.js 20 or newer and npm.
- Docker Desktop with the Linux engine available for the Compose Valkey service.
- Optional Gemini API key for Gemini Live sessions and optional Murf API key for grounding speech.
- Optional ngrok account and agent authtoken for an external HTTPS phone demo.
- EAS cloud builds need an EAS project link; this repository does not have a linked EAS project ID configured yet.

### 1. Clone & Install

From PowerShell, clone the existing GitHub repository and install each package separately:

~~~powershell
Set-Location $env:USERPROFILE\Pictures
$repoRoot = Join-Path $env:USERPROFILE 'Pictures\anchorcall'
git clone https://github.com/Fahad-200/anchorcall.git $repoRoot
Set-Location (Join-Path $repoRoot 'anchorcall-backend')
npm ci
Set-Location (Join-Path $repoRoot 'anchorcall-app')
npm ci
~~~

The web export is built from the backend package using build:all. There is no root npm workspace.

### 2. Environment Variables

Copy the backend example and put credentials only in the ignored backend .env file. Do not prefix Gemini or Murf secrets with EXPO_PUBLIC_.

~~~powershell
Set-Location ..\anchorcall-backend
Copy-Item .env.example .env
notepad .env
~~~

| Variable | Required | Purpose | Safe default / example |
| --- | --- | --- | --- |
| PORT | No | Express HTTP and WebSocket port. | 4000 |
| HOST | No | Bind address. | 0.0.0.0 |
| FRONTEND_ORIGIN | No | CORS origin for separate-origin development. | * |
| GEMINI_API_KEY | For Gemini Live | Backend-only Google Gemini API credential. | Empty means no Gemini connection. |
| GEMINI_LIVE_MODEL | No | Primary Live model name. | gemini-4-live |
| GEMINI_FALLBACK_MODEL | No | Fallback Live model name. | gemini-3.8-live |
| VALKEY_URL | No | Valkey/Redis protocol endpoint. | redis://127.0.0.1:6379 |
| L4A_TRUTH_PING_TIMEOUT_MS | No | Wait before the memory-check fallback. | 5000 |
| L5_UPI_COOLDOWN_SECONDS | No | Simulated payment safety cooldown. | 120 |
| MURF_API_KEY | No | Backend-only Murf credential. | Empty disables Murf requests. |
| MURF_STREAM_URL | No | Murf streaming endpoint. | https://in.api.murf.ai/v1/speech/stream |
| MURF_SCAMMER_VOICE_ID | No | Optional configured voice ID. | Abhinav |
| MURF_GROUNDING_VOICE_ID | No | Optional grounding voice ID read by the server. | Falls back to MURF_SCAMMER_VOICE_ID, then Abhinav. |
| EXPO_PUBLIC_API_BASE | Separate-origin Expo only | Backend origin embedded in the Expo client bundle. | http://localhost:4000 for a local laptop browser. |

EXPO_PUBLIC_API_BASE is build-time public configuration, not a place for credentials. Leave it unset for the one-origin Express-served build.

### 3. Boot Infrastructure & Seed Data

Start Valkey first. The backend seeds synthetic family and scenario data into Valkey at startup, while keeping static synthetic JSON as a fallback.

~~~powershell
Set-Location (Join-Path $env:USERPROFILE 'Pictures\anchorcall\anchorcall-backend')
docker compose up -d valkey
docker compose ps
docker exec anchorcall-valkey valkey-cli PING
npm.cmd run dev
~~~

The expected Valkey response is PONG. The health route reports Valkey connection state and ping latency. A disconnected Valkey does not make the HTTP server unreachable, but shared cooldown and Pub/Sub behavior should be checked before calling the whole stack healthy.

### 4. Run Locally or Expose Live via Tunnel (Cross-Device Demo)

For separate-origin Expo development, keep the backend running in Terminal 1 and run Expo web in Terminal 2. Set EXPO_PUBLIC_API_BASE to the laptop's LAN address if another device must reach the backend.

~~~powershell
Set-Location (Join-Path $env:USERPROFILE 'Pictures\anchorcall\anchorcall-app')
$lanIp = Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notmatch 'Loopback|vEthernet|WSL' -and $_.IPAddress -notlike '169.254*' } | Select-Object -First 1 -ExpandProperty IPAddress
$env:EXPO_PUBLIC_API_BASE = "http://$($lanIp):4000"
npm.cmd run web -- --host lan --port 8081
~~~

Open http://localhost:8081/parent on the laptop and http://localhost:8081/guardian in another tab. For a phone on the same Wi-Fi, use the LAN URL printed by Expo; Windows Firewall must allow the development ports.

For one public HTTPS origin, build and run Express so it serves both API and Expo bundle, then tunnel port 4000:

~~~powershell
Set-Location (Join-Path $env:USERPROFILE 'Pictures\anchorcall\anchorcall-backend')
npm.cmd run build:all
npm.cmd run start
~~~

In another PowerShell terminal, configure ngrok once and start the tunnel. Read-Host avoids saving the token in repository files or shell history as a literal command argument.

~~~powershell
$env:NGROK_AUTHTOKEN = Read-Host "Paste the ngrok agent authtoken"
ngrok config add-authtoken $env:NGROK_AUTHTOKEN
ngrok http 4000
~~~

Open the HTTPS forwarding URL printed by ngrok with /parent on the laptop and /guardian on the phone. Both use the same tunnel. The app's network origin is visible in browser developer tools, and demo endpoints have no authentication; use synthetic data only while the tunnel is open. A permanent HTTPS deployment behind a same-origin proxy avoids rotating tunnel addresses.

To run the Android target locally, use npm.cmd run android from anchorcall-app with Android Studio/SDK and a device or emulator installed. Native Android scenario and text analysis paths are present; live native microphone capture is not implemented. Before EAS cloud builds, run npx eas-cli init and replace the app config's project ID with the linked project ID.

---

---

## 7. API & Real-Time WebSocket Reference

The browser client calls the Express API on the same origin in the compiled demo; local Expo development points it at port 4000. API errors use JSON shaped as { "ok": false, "code": "…", "message": "…" }; a payment pause is the expected HTTP 423 business response and includes remainingSeconds.

### REST Endpoints

| Method | Endpoint | Purpose | Request payload | Response / status |
| --- | --- | --- | --- | --- |
| GET | /api/health | Backend and dependency status. | None. | 200; Gemini/Murf configuration and Valkey state/latency. |
| GET | /api/vault | Synthetic family vault and scenario metadata. | None. | 200; static in-process fixtures. |
| GET | /api/scenarios | Public synthetic scenarios and family context. | None. | 200; private accepted memory answers are removed. |
| GET | /api/audio/provenance | AnchorMark manifest. | None. | 200; SHA-256 fixture metadata, not a SynthID detector. |
| POST | /api/voice/grounding | Request a short Murf grounding MP3. | { "kind": "memory_check" } or { "kind": "scam_stopped" }. | 200 audio/mpeg; 429 busy; 502/503 unavailable. |
| POST | /api/sessions | Create a protection session. | Optional scenarioId, connectGemini, callMetadata, and faults. | 201 session snapshot. |
| GET | /api/sessions/{id} | Read current session snapshot. | None. | 200; 404 if absent. |
| POST | /api/demo/scenarios/{scenarioId}/start | Start a synthetic case; choose audio or transcript fallback. | Optional connectGemini and streamAudio booleans. | 201 session, scenario, fallback flag, and optional audio URL. |
| POST | /api/sessions/{id}/simulate/{scenarioId} | Start scripted deterministic turns. | None. | 200 started; 404 for unknown session/scenario. |
| POST | /api/sessions/{id}/utterance | Submit a transcript turn. | { "speaker": "CALLER" or "VICTIM", "text": "…" }. | 200 updated session. |
| PATCH | /api/sessions/{id}/faults | Toggle scenario fault flags. | Optional L1/L3/L4A boolean flags. | 200 updated session. |
| POST | /api/sessions/{id}/events/upi-opened | Simulate opening a payment app during a call. | None. | 200 updated session. |
| POST | /api/sessions/{id}/guardian-reply | HTTP alternative to a guardian socket reply. | decision and optional pingId. | 200 updated session; 404 if invalid. |
| POST | /api/sessions/{id}/memory-answer | Submit the caller's answer to the private check. | callerResponseText and optional didCallerDodgeOrGetAngry. | 200; singular /api/session/{id}/memory-answer is also accepted. |
| POST | /api/sessions/{id}/decoy/activate | Mute parent microphone and switch connected Gemini to decoy mode. | Empty JSON object. | 200 updated session. |
| POST | /api/sessions/{id}/upi/attempt | Evaluate the simulated payment gate. | amountInr and recipientUpi. | 200 allowed; 423 safety cooldown; 400/404 invalid request/session. Singular /api/session/{id}/upi-attempt is accepted. |
| GET | /api/sessions/{id}/report | Generate the 1930 incident summary. | None. | 200; saved to Valkey for 24 hours when available. |
| GET | /api/sessions/{id}/ui | Fetch server-driven generative card events. | None. | 200 cards; unknown card types are ignored by the closed client registry. |
| GET | /api/sessions/{id}/events | Subscribe to session snapshots/cards using SSE. | None. | text/event-stream; client reconnects. |
| POST | /api/sessions/{id}/reset | Close Gemini and clear session state. | Empty JSON object. | 200; singular /api/session/{id}/reset is accepted. |

### Real-Time WebSocket Channels

| Channel | Direction | Event types | Payload schema summary |
| --- | --- | --- | --- |
| /ws/parent?sessionId={id} | Client → server | AUDIO_PCM_16K, AUDIO_END, TEXT_UTTERANCE | Base64 mono PCM16 at 16 kHz; text includes optional speaker and text. |
| /ws/parent?sessionId={id} | Server → client | SESSION_SNAPSHOT, AI_AUDIO_CHUNK, AI_INTERRUPTED, pipeline events, ERROR | Events have type, sessionId, timestamp, and optional payload. Gemini chunks are 24 kHz PCM. |
| /ws/guardian | Server → guardian | TRUTH_PING_DISPATCHED | Top-level sessionId; payload includes pingId, relative name, summary, expiry, and status. Pending pings replay on reconnect. |
| /ws/guardian | Guardian → server | GUARDIAN_REPLY | sessionId, pingId, and decision I_AM_SAFE or ITS_REALLY_ME. |
| /ws/guardian | Server → guardian | GUARDIAN_REPLY_ACCEPTED, ERROR | Acknowledgement includes sessionId and pingId; malformed frames receive a bounded error response if the socket is open. |

The SSE body is JSON with a session snapshot and cards array. The browser uses EventSource; native builds use react-native-sse with cleanup and exponential retry. The complete route list is in [docs/api-reference.md](docs/api-reference.md).

---

## 8. Verification, Testing & Edge-Case Scenarios

The repository has typecheck, lint, and production web-export commands plus a health endpoint. It does not currently define an automated unit-test or browser-e2e script; scenario verification runs through the live API and UI.

### Automated Verification Commands

~~~powershell
Set-Location $env:USERPROFILE\Pictures\Camera Roll\quadhackathon\anchorcall-backend
npm.cmd run typecheck
npm.cmd --prefix ..\anchorcall-app run typecheck
npm.cmd --prefix ..\anchorcall-app run lint
npm.cmd run build:all
Invoke-RestMethod http://localhost:4000/api/health
docker exec anchorcall-valkey valkey-cli PING
~~~

build:all runs both TypeScript checks and exports the Expo web bundle. Health HTTP 200 means Express is responding; inspect valkeyConnected as a separate readiness signal.

### Core Test Scenarios Covered

| Scenario | Conditions / fault path | Expected real-time outcome |
| --- | --- | --- |
| Voice-clone pressure | Synthetic caller with urgency, secrecy, and money request; optional PCM audio/Gemini Live. | Pipeline escalates and UI asks family to verify before simulated payment. |
| Guardian offline | No guardian reply before L4A timeout. | SSE updates to private-memory question; a wrong/refused answer engages the safety pause. |
| Genuine emergency | Guardian confirms the relative is real. | Pipeline backtracks to VERIFIED_SAFE and simulated gate can allow payment. |
| Guardian reconnect | Drop and reopen /ws/guardian while a ping is pending. | Server replays the ping; client keeps one active alert and does not vibrate twice for the same pingId. |
| Payment cooldown | Simulated transfer during verification or active L5 cooldown. | HTTP 423 with finite seconds; UI timer derives from an absolute target time. |
| Malformed API/socket input | Invalid JSON or unknown API path. | Normalized JSON error or bounded WebSocket error; no Express HTML stack trace reaches the client. |
| Provider or Valkey delay | Murf, Gemini, or Valkey unavailable/slow. | Requests time out or use deterministic/browser speech fallback; health reports Valkey disconnect. |

---

## 9. Scope Transparency: Live vs. Simulated Components

AnchorCall contains live infrastructure integrations and live browser transports, but it remains a synthetic safety demonstration. It must not be presented as an identity-authentication product, a phone-call interception service, or a production payment control.

**Running live when configured:**

- Express serves REST, SSE, the Expo export, and parent/guardian WebSocket channels.
- Valkey provides Pub/Sub, session/telemetry keys, dossier retention, and the UPI cooldown key when reachable.
- Gemini Live can receive browser PCM16 audio and return transcripts, tool calls, and PCM output when the backend has a valid key and the requested model is available.
- Murf can synthesize a short grounding message from the backend; browser speech is the fallback.
- Browser microphone capture uses a secure context and Web Audio. Native Android microphone capture is not implemented.

**Simulated / Synthetic for Demo Portability:**

- Names, family relationships, caller numbers, call metadata, secret memory answers, transcripts, and all five scenario MP3 fixtures are synthetic.
- The UPI screen is a verdict demonstration only. No payment app is opened and no money is transferred.
- Caller-region, language, and accent context is heuristic. A mismatch does not authenticate a caller and is not proof of fraud.
- AnchorMark records known fixture provenance and SHA-256 integrity. It is not Google SynthID and does not detect arbitrary AI-generated speech.
- Platform call screening, SIM/carrier verification, real telecom interception, and native Android microphone capture are not implemented.

**Security & Privacy Design:**

- Gemini and Murf credentials are read by the backend from anchorcall-backend/.env; they must never be exposed in EXPO_PUBLIC_* values.
- The browser session ID is stored in sessionStorage; theme preference uses AsyncStorage. Explicit session reset clears the in-memory session and per-session persisted data when Valkey is reachable.
- Valkey session and telemetry keys use one-hour TTLs; generated dossier records use a 24-hour TTL. Synthetic family/scenario seed records are shared fixtures and are not deleted by per-session reset.
- Guardian and REST routes do not have authentication. Ngrok exposes the origin publicly while active, and requests reveal that origin in browser tools. Use only synthetic data for a tunnel demo; do not treat this setup as production-secure.

---

## 10. Frequently Asked Questions (FAQ)

These answers describe this repository and its current demo limits. AnchorCall signals support a human verification step; they do not prove a caller's identity.

### Does AnchorCall detect an AI voice clone with certainty?

No. Gemini Live can provide transcript and tool signals when configured, while deterministic pipeline stages check call context and coercive language. AnchorMark verifies the known synthetic fixture manifest; it does not detect arbitrary cloned voices or implement SynthID.

### Does AnchorCall make real UPI payments or block a real banking app?

No. The app sends a simulated transfer request to an Express route and displays the server verdict. It does not integrate with UPI or control another banking application.

### Can an accent or language mismatch identify a scammer?

No. Regional and language context is a weak clue that can be wrong. The pipeline must combine other signals and ask the family to verify through a known channel.

### What works if Gemini, Murf, or Valkey is offline?

Transcript scenarios work without Gemini; grounding speech can fall back to browser speech; synthetic JSON remains available when Valkey fixture data is absent. The health route reports Valkey separately, and the in-memory fallback does not provide shared Pub/Sub or persistent cooldown behavior.

### Does live microphone audio work on Android?

No. Live browser microphone capture is implemented for the web app over a secure context. Android has the scenario and text-analysis path, but native microphone capture and an EAS device build have not been verified here.

### What network access does a public ngrok demo expose?

The tunnel exposes the backend origin, including unauthenticated demo routes. The origin is visible to browsers and users with developer tools. Use synthetic fixtures only and stop the tunnel when the demo is over.

---

## 11. Roadmap & Future Production Enhancements

Production readiness needs additional platform and security work beyond the current demo. These are future tasks, not implemented features.

- [ ] Add scoped authentication and authorization for parent sessions and guardian replies before exposing the service to non-synthetic users.
- [ ] Implement and device-test native Android audio capture and the EAS project configuration.
- [ ] Add automated browser tests for network loss, guardian reconnect, malformed payloads, and accessible status announcements.
- [ ] Replace heuristic context signals with independently evaluated, consent-based sources and document false-positive handling.
- [ ] Define production data deletion, audit, rate-limit, and incident-response policies before handling real family or call data.

---

## 12. License & Acknowledgments

AnchorCall is distributed under the [MIT License](anchorcall-backend/LICENSE). The repository is a hackathon project using Expo, React Native, Express, Valkey, Google Gemini, and optional Murf integrations; those services remain subject to their own terms.

**Built for:** a family-call safety hackathon prototype. No team or event attribution is encoded in the source, so this README does not invent one.

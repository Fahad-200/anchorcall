# AnchorCall

**A responsive web and Android family-safety demo for high-pressure voice scam calls.** AnchorCall listens for coercion, checks call context against a synthetic family vault, and asks for an independent family verification before a rushed transfer.

The web app is built with Expo SDK 58, React Native 0.88, React 19, and strict TypeScript. The backend uses Express, WebSockets, SSE, Valkey, Gemini Live, and optional Murf-generated scenario audio.

## Demo experience

1. Choose **Start live audio check**, allow microphone access, speak for a few seconds, then choose **Stop & analyze** to see the transcript, risk state, and layer evidence.
2. Or select one of five synthetic calls. One begins as an ordinary family conversation before it turns into a coercive emergency; another checks a Kannada-family language context after a claimed Hindi-speaking regional handover.
3. Inspect six family memory prompts, risk telemetry, guardian verification, and the synthetic audio provenance panel.

The live microphone is designed for a laptop browser. Android can run the same scenario and transcript analysis flow. Browser microphone access requires `localhost` or HTTPS.

## Run locally (PowerShell)

Requirements: Node.js 22+, npm, and Docker Desktop.

**Terminal 1 — Valkey and backend** (from the repository root):

```powershell
Set-Location .\anchorcall-backend
docker compose up -d
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
# Add GEMINI_API_KEY to .env for live audio analysis.
# MURF_API_KEY is optional when the generated MP3 assets are already present.
npm ci
npm run dev
```

**Terminal 2 — Expo web app**:

```powershell
Set-Location .\anchorcall-app
npm ci
$env:EXPO_PUBLIC_API_BASE = "http://localhost:4000"
npm run web
```

Open `http://localhost:8081`. The desktop layout expands across wide screens; narrow screens switch to a single-column touch layout from 320px upward. The UI does not display backend hostnames, route paths, or internal error responses.

## Share the live demo with ngrok

The page and its API need separate HTTPS tunnels. The page's public JavaScript calls the backend tunnel, while the backend remains out of the UI. Keep Valkey on loopback and stop both tunnels after the demo.

Install the Windows ngrok agent from the Microsoft Store with `winget install ngrok -s msstore`, then add the authtoken from your ngrok dashboard:

```powershell
ngrok config add-authtoken <YOUR_NGROK_AUTHTOKEN>
```

Start the backend and Valkey as above. In a second terminal, run `ngrok http 4000` and copy the HTTPS forwarding URL. Start Expo with that URL so it is embedded in the web bundle:

```powershell
Set-Location .\anchorcall-app
$env:EXPO_PUBLIC_API_BASE = "https://YOUR-BACKEND-TUNNEL.ngrok-free.app"
npm run web -- --port 8081
```

In a third terminal, run `ngrok http 8081`. Open and share that second HTTPS URL. Rebuild/restart Expo if the backend tunnel URL changes. Both tunnel URLs are temporary and may rotate; deploying the frontend and backend to HTTPS hosts such as Vercel and Render gives stable links. Do not paste ngrok or API tokens into this repository.

## Synthetic audio and AnchorMark

The five fixture voices are synthetic Murf Falcon 2.1 audio. To regenerate them and seed the family vault/scenarios into Valkey, set `MURF_API_KEY` in the ignored backend `.env`, then run from `anchorcall-backend`:

```powershell
npm run seed:audio
```

The script writes MP3s under `public/demo-audio/` and an `AnchorMark` SHA-256 manifest. AnchorMark proves the identity of these known fixture files and records a rolling integrity fingerprint for streamed PCM; it does **not** detect or watermark arbitrary AI audio. Live voice review uses Gemini acoustic cues, transcript context, and family verification. Language mismatch is a low-confidence prompt to verify; accent alone never proves identity or fraud.

All names, phone numbers, family memories, caller scripts, and UPI values are fabricated. Private memory answers stay server-side and are removed from API and SSE responses. This is a demonstration, not a production call blocker or forensic AI detector. The ngrok tunnel is public while active; stop it when your demo ends.

## Verify

```powershell
Set-Location .\anchorcall-backend
npm run typecheck
Set-Location ..\anchorcall-app
npm run typecheck
npm run lint
npx expo export --platform web
```

`anchorcall-app/README.md` and `anchorcall-backend/README.md` have component-specific setup and architecture notes. The Android EAS project ID still needs to be initialized in `anchorcall-app/app.json` before an EAS cloud build.

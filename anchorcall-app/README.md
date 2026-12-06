# AnchorCall

AnchorCall gives families a quiet moment to verify urgent calls. The end-user views are `/parent` and `/guardian`; presenter scenarios are available with `/parent?demo=1` or by triple-tapping the small AnchorCall mark.

## Stack

Expo SDK 58, React Native 0.88, React 19, strict TypeScript, Metro single-file web/PWA output, and EAS Android. Styling lives in `src/theme.ts`; Context holds shared app state. The UI uses a closed generative-card registry with a boundary per card. Unknown component names render nothing.

## Install and local development

Start Docker Desktop, then in PowerShell Terminal 1:

```powershell
Set-Location "C:\Users\Fahad\Pictures\Camera Roll\quadhackathon\anchorcall-backend"
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm.cmd ci
docker compose up -d valkey
npm.cmd run dev
```

In Terminal 2, run the Expo development web server:

```powershell
Set-Location "C:\Users\Fahad\Pictures\Camera Roll\quadhackathon\anchorcall-app"
npm.cmd ci
$env:EXPO_PUBLIC_API_BASE = "http://localhost:4000"
npm.cmd run web -- --host lan --port 8081
```

Open `http://localhost:8081/parent`. Open `http://localhost:8081/guardian` in a second tab or device. For a phone on the same Wi-Fi, use the laptop's LAN address for both the Expo page and `EXPO_PUBLIC_API_BASE`.

## One HTTPS link for a remote phone or demo

The backend serves the compiled Expo app and all APIs from port 4000. Build and launch it from Terminal 2:

```powershell
Set-Location "C:\Users\Fahad\Pictures\Camera Roll\quadhackathon\anchorcall-backend"
npm.cmd run start:ngrok
```

This runs backend and frontend typechecks, exports the web app into `anchorcall-app/dist`, and starts Express on port 4000. In Terminal 3, expose that one port:

```powershell
$ngrok = "C:\Users\Fahad\AppData\Local\Microsoft\WinGet\Packages\Ngrok.Ngrok_Microsoft.Winget.Source_8wekyb3d8bbwe\ngrok.exe"
& $ngrok http 4000
```

Open the same HTTPS forwarding URL on the laptop and phone:

```text
https://YOUR-NGROK-DOMAIN/parent
https://YOUR-NGROK-DOMAIN/guardian
```

You need an ngrok account and its **agent authtoken**, not an API key. Get it from the dashboard's [Your Authtoken page](https://dashboard.ngrok.com/get-started/your-authtoken), then save it once on this laptop:

```powershell
& $ngrok config add-authtoken "PASTE_YOUR_NGROK_AUTHTOKEN_HERE"
& $ngrok config check
```

The account/token flow and Windows installation are documented in [ngrok's Windows setup guide](https://ngrok.com/download/windows?tab=download) and [CLI quickstart](https://ngrok.com/docs/gateway/endpoints/agent-cli-quickstart). Keep the token private. Stop the tunnel with Ctrl+C. The same-origin URL is visible in browser developer tools, and the backend routes do not have authentication. Use only synthetic demo data while the public tunnel is open. Deploying both behind HTTPS hosting and a same-origin proxy gives a stable link without a tunnel.

## Demo behavior

The parent screen hides technical pipeline detail. On a family check timeout, it shows the server's memory question and lets the parent report what the caller answered. A scam confirmation pauses the simulated UPI flow, offers call handover, and creates a plain-English 1930 summary. The app never initiates a real UPI transfer. The guardian screen uses a reconnecting WebSocket and replays a still-pending family check after reconnect. Live mic capture requires HTTPS or localhost; Expo native Android currently supports the scenario/text path but does not include native microphone capture.

The backend requires its private `.env` values for Gemini and Murf. Their credentials never belong in Expo's `EXPO_PUBLIC_*` variables. If Murf voice playback is unavailable, the web app falls back to an `en-IN` browser speech voice.

## Checks

```powershell
Set-Location "C:\Users\Fahad\Pictures\Camera Roll\quadhackathon\anchorcall-backend"
npm.cmd run build:all
```

`npm run build:all` checks both TypeScript projects and exports the Expo web bundle. For standalone development checks, run `npm.cmd run typecheck` and `npm.cmd run lint` in `anchorcall-app`.

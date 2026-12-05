# AnchorCall app

Expo SDK 58 + React Native 0.88 + React 19 + strict TypeScript. Metro serves the responsive web/PWA build; EAS builds Android.

## Install and run

```powershell
npm ci
$env:EXPO_PUBLIC_API_BASE = "http://localhost:4000"
npm run web
```

Open `http://localhost:8081`. Start the backend and Valkey first; the full setup is in the root README.

To run Android, set `EXPO_PUBLIC_API_BASE` to the laptop's network address or HTTPS backend tunnel, then run `npm run android`. For EAS, initialize the app project ID in `app.json` before running `eas build --platform android --profile preview`.

## HTTPS / ngrok

The browser microphone requires a secure context. Run one ngrok tunnel for the backend (`ngrok http 4000`), set `EXPO_PUBLIC_API_BASE` to its HTTPS URL **before** starting Expo, then run Expo web on port 8081 and start another tunnel (`ngrok http 8081`) for the page. The backend URL is used for networking and is not rendered in the product UI. Ngrok URLs rotate; Vercel/Render HTTPS deployments provide stable URLs. Never expose Valkey.

## Live audio and scenarios

Choose **Start live audio check**, allow microphone access, speak normally, then choose **Stop & analyze**. The browser streams PCM through WebSocket to Gemini Live; the UI polls for the final transcript and displays the pipeline verdict. The five scenario buttons stream a generated Murf MP3 when present, otherwise the backend runs the scenario transcript through the same pipeline. Android currently supports scenario/transcript analysis; native microphone capture is not included.

## UI and safety

Style tokens live in `src/theme.ts`; responsive cards reflow for phone and desktop; motion respects the reduced-motion accessibility setting. The generative UI uses a closed component registry, per-card error boundaries, and SSE updates with reconnect backoff. The six memory questions are visible, while their answers remain on the server.

AnchorMark lists SHA-256 fingerprints for known synthetic demo files. A hash identifies the exact fixture; it is not a general AI-audio watermark detector. Live audio gets a session integrity fingerprint and Gemini acoustic review. Accent/language context is a low-confidence verification cue only.

## Checks

```powershell
npm run typecheck
npm run lint
npx expo export --platform web
```

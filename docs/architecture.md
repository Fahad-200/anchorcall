# AnchorCall Architecture

This document describes implemented components and data flow in the repository. It distinguishes live provider integrations from deterministic synthetic scenarios.

## Components

| Component | Source | Responsibility |
| --- | --- | --- |
| Expo client | anchorcall-app/App.tsx | Routes /parent and /guardian; hosts presenter-only scenarios; renders call state and safety actions. |
| Session state | anchorcall-app/src/SessionContext.tsx | Holds session/cards, stores browser session key in sessionStorage, subscribes to SSE, reconnects with backoff, and cleans up. |
| Audio client | anchorcall-app/src/AudioControl.tsx | Captures web mic audio, resamples to mono PCM16 at 16 kHz, streams parent WebSocket frames, and plays Gemini PCM output at 24 kHz. |
| Safe HTTP client | anchorcall-app/src/api.ts | Adds ngrok bypass header, bounded timeouts, JSON content-type checks, normalized client messages, and one retry for idempotent methods. |
| Express server | anchorcall-backend/src/server.ts | REST handlers, SSE, static Expo serving, JSON errors, and parent/guardian WebSocket routes. |
| Pipeline orchestrator | anchorcall-backend/src/engine/pipelineOrchestrator.ts | Owns in-memory sessions, timers, sockets, Truth Pings, decision backtracking, and event emission. |
| Gemini adapter | anchorcall-backend/src/services/geminiLiveService.ts | Connects Gemini Live when configured; receives transcripts/audio/tool calls and guards provider callback errors. |
| Valkey adapter | anchorcall-backend/src/services/valkeyService.ts | Uses Pub/Sub and TTL keys for guardian messaging, cooldown state, session data, telemetry, and dossiers. |
| Synthetic fixtures | anchorcall-backend/data/syntheticData.json and src/data/familyVault.ts | Supplies non-real family profiles, memory prompts, and scripted calls. |

## Pipeline stages

1. L1 evaluates caller and call metadata, including saved-contact mismatch, VoIP status, hour, and payment-app-open events.
2. L2 updates coercion flags from transcript patterns or Gemini tool signals. Crisis/urgency/secrecy/money combinations can escalate verification.
3. L3 compares transcript/context with the synthetic family profile. Regional and language observations are weak signals and are not treated as proof.
4. L4A sends a time-limited Truth Ping to guardian WebSockets and Valkey Pub/Sub. Reconnecting guardians receive a pending ping.
5. When L4A times out, L4B asks the parent a private-memory question; accepted answers stay out of public scenario/API responses.
6. L5 applies a simulated payment gate and cooldown, or switches an available Gemini session to a decoy prompt after user takeover.

## Transports and resilience

- REST uses /api/*; HTTP errors are normalized JSON. A 423 payment pause is a business result and contains remainingSeconds.
- The parent WebSocket receives AUDIO_PCM_16K, AUDIO_END, or TEXT_UTTERANCE; it may return session snapshots and 24 kHz Gemini audio chunks.
- The guardian WebSocket receives TRUTH_PING_DISPATCHED and accepts GUARDIAN_REPLY. Ping IDs prevent duplicate UI alerts and vibration.
- SSE provides a snapshot and server-generated card list. The client backs off on disconnect and closes the source and retry timer during cleanup.
- Fetches have explicit time limits, verify response types before JSON parsing, and retry only idempotent methods once. Murf is time-limited; Valkey commands have a bounded command timeout and no offline command queue.

## Single-origin deployment

npm run build:all exports the Expo web app into anchorcall-app/dist. Express serves that output and APIs on port 4000, so one HTTPS tunnel can expose /parent, /guardian, /api/*, /demo-audio/*, SSE, and WebSockets. Local development may run Expo on port 8081 with EXPO_PUBLIC_API_BASE set to the backend.

## Live and synthetic boundaries

Gemini Live, Murf synthesis, Valkey Pub/Sub/TTL storage, browser microphone capture, REST, SSE, and WebSockets are integrations when configured and reachable. People, call history, memory answers, caller metadata, and five MP3 cases are synthetic. The payment verdict is not a UPI transaction. AnchorMark checks committed fixture provenance with SHA-256; it is not SynthID or a general voice-clone detector.

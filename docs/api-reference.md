# AnchorCall API Reference

The API is served by anchorcall-backend/src/server.ts. In a built demo, Express also serves the Expo export from the same origin. Unsuccessful HTTP responses use normalized JSON with ok:false, code, and a short message; HTTP 423 also returns remainingSeconds.

## REST routes

| Method | Path | Body / result |
| --- | --- | --- |
| GET | /api/health | Dependency configuration and Valkey ping/connection status. |
| GET | /api/vault | Synthetic family vault and scenario summaries. |
| GET | /api/scenarios | Public scenarios, victim context, trusted relatives, and regional-signal policy. Private expected answers are removed. |
| GET | /api/audio/provenance | AnchorMark fixture manifest. |
| POST | /api/voice/grounding | Body kind memory_check or scam_stopped; returns audio/mpeg when Murf is available. |
| POST | /api/demo/scenarios/:scenarioId/start | Optional connectGemini and streamAudio booleans; returns session and optional fixture URL. |
| POST | /api/sessions | Optional scenarioId, connectGemini, callMetadata, and faults; returns HTTP 201 session. |
| GET | /api/sessions/:id | Current session snapshot. |
| POST | /api/sessions/:id/simulate/:scenarioId | Starts deterministic scripted turns. |
| POST | /api/sessions/:id/utterance | speaker CALLER or VICTIM and text. |
| PATCH | /api/sessions/:id/faults | Optional fault-injection boolean fields. |
| POST | /api/sessions/:id/events/upi-opened | Simulates opening a payment app during the call. |
| POST | /api/sessions/:id/guardian-reply | decision I_AM_SAFE_SCAM or IT_IS_REALLY_ME, optional pingId. |
| POST | /api/sessions/:id/memory-answer | callerResponseText and optional didCallerDodgeOrGetAngry. Singular /api/session/:id/memory-answer alias is supported. |
| POST | /api/sessions/:id/decoy/activate | Mutes parent audio and switches connected Gemini to its decoy prompt. |
| POST | /api/sessions/:id/upi/attempt | amountInr and recipientUpi; singular /api/session/:id/upi-attempt alias is supported. |
| GET | /api/sessions/:id/report | Generates synthetic 1930 incident dossier. Singular /api/session/:id/dossier alias is supported. |
| GET | /api/sessions/:id/ui | Server-generated generative cards. |
| GET | /api/sessions/:id/events | SSE session snapshot and cards. |
| POST | /api/sessions/:id/reset | Resets session and per-session Valkey keys. Singular /api/session/:id/reset alias is supported. |

Unknown /api paths return JSON 404s for all HTTP methods. Invalid request bodies return JSON validation errors. HTTP 423 is an expected payment pause.

## WebSocket contracts

### Parent audio channel

Connect to /ws/parent?sessionId={sessionId}. Client event frames:

- AUDIO_PCM_16K: base64 PCM16 mono 16 kHz samples.
- AUDIO_END: end the caller audio stream.
- TEXT_UTTERANCE: speaker CALLER or VICTIM and transcript text.

Server events include SESSION_SNAPSHOT, AI_AUDIO_CHUNK, AI_INTERRUPTED, pipeline events, and ERROR. Each server event has type, sessionId, timestamp, and optional payload. Gemini audio payloads are 24 kHz PCM.

### Guardian channel

Connect to /ws/guardian. The server sends TRUTH_PING_DISPATCHED with top-level sessionId and a payload containing pingId, targetRelativeName, summary, expiry, and status. A guardian replies with GUARDIAN_REPLY, sessionId, pingId, and decision I_AM_SAFE or ITS_REALLY_ME. Accepted replies receive GUARDIAN_REPLY_ACCEPTED.

Pending pings replay after guardian reconnect. The frontend retains one active ping and deduplicates vibration by pingId. All WebSocket sends check OPEN state; malformed frames are caught.

## Server-sent events

Subscribe to /api/sessions/:id/events. Each data message is JSON with the current session and card list. Browser EventSource and native react-native-sse clients close and reconnect with bounded exponential backoff.

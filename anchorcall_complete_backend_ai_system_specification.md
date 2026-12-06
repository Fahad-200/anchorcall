# AnchorCall — Master Backend, AI Pipeline & System Prompt Specification

> **Scope:** Complete backend architecture, 5-layer fail-safe defense logic, `gemini-4-live` WebSocket orchestration, master system prompt, non-blocking tool schemas, Supabase Realtime out-of-band verification, synthetic test datasets, and frontend integration contract.
> **Excluded by Design:** Frontend UI components (to be wired manually against Section 9's API/WebSocket contract) and secret API keys (to be added manually via `.env`).
> **Language Standard:** 100% English across all prompts, tool schemas, audio transcripts, telemetry logs, and 1930/NCRP incident dossiers (Hack2Skill AI Evaluator requirement).

---

## 1. Product Strategy & Core Architecture

### 1.1 Strategic Focus
* **Attack Stage Targeted:** **Stage 02 — The Hook** (real-time live call manipulation after the scammer bypasses telecom spam filters).
* **Deep-Dive Scam Type:** **AI Voice-Cloned Family Emergency** (e.g., *"Mom, I crashed my car, police are here, don't tell Dad, send ₹40,000 via UPI right now"*).
* **Core Paradigm Shift:** **Two-Factor Authentication for Human Trust.** Instead of relying solely on brittle passive deepfake scoring, AnchorCall combines real-time coercion/panic analysis with **Active Out-of-Band Human Verification (Truth-Ping)**, an automatic **Offline Memory Challenge Fallback**, and a **Zero-False-Alarm Backtrack Loop**.

### 1.2 The "Zero-Leakage" Swiss Cheese Pipeline
Every layer attempts its maximum to stop the scam independently. If any single layer is bypassed (hacked SIM, flawless next-gen voice clone, or offline family phone), downstream layers automatically absorb the threat before money leaves the victim's account.

| Layer | Name | Engine / Tech | Target Latency | Primary Function | Fail-Safe Redundancy |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **L1** | Context & Call-Graph Triage | Deterministic TS rules | `0 ms` | Flags unknown/VoIP number claiming a saved relative's identity, odd call hours, or mid-call UPI app launch. | If scammer spoofs/hacks a real SIM, **L2** still catches the hook script. |
| **L2** | Coercion & Panic Engine | `gemini-4-live` (streaming PCM) | `< 300 ms` | Detects the 4 universal hook markers (**Crisis**, **Urgency**, **Secrecy**, **Money Pull**) + victim vocal distress. | If scammer stays calm, **L3 + L4** still enforce identity proof before money moves. |
| **L3** | Acoustic & Profile Consistency | `gemini-4-live` + Family Vault | `< 500 ms` | Flags synthetic cadence, unnatural turn-taking lag on interruptions, and factual contradictions against the Family Vault (e.g., wrong city/schedule). | If deepfake audio is 100% indistinguishable, **L4** breaks it without relying on audio artifacts. |
| **L4** | Dual Active Reality Gate | **L4A:** Supabase Realtime Broadcast<br>**L4B:** Family Vault Memory Challenge | `2–8 sec` | **L4A (Truth-Ping):** Silently pings the real relative's phone (`I AM SAFE` vs `IT'S REALLY ME`).<br>**L4B (5-Sec Fallback):** If L4A times out, surfaces a private family question only the real relative knows. | If real relative's phone is dead/offline, **L4B** auto-fires at `t = 5000 ms`. If verified real, **Backtrack Loop** resets state to `VERIFIED_SAFE`. |
| **L5** | Circuit-Breaker & Money Lock | State Machine + `gemini-4-live` Decoy Mode + Dossier Builder | `Instant` | Plays calm pre-recorded family voice message, triggers 2-minute UPI cool-down lock, offers 1-tap **AI Decoy Handover** to extract scammer UPI/bank details, and compiles a **1930 / NCRP / Chakshu** dossier. | Even if the victim freezes in fear, 1-tap AI Decoy isolates the victim and locks payment. |

### 1.3 Live vs. Simulated Transparency Boundary (For Hack2Skill Judges)
* **100% Live in Backend:** Real-time audio/text reasoning on `gemini-4-live`, non-blocking function calling, deterministic L1 triage, live telemetry streaming, Supabase Realtime cross-device Truth-Ping, 5-second L4B timeout fallback, AI Decoy persona switch, and 1930/NCRP dossier generation.
* **Simulated for Browser Demo Portability:** Telecom carrier call interception (simulated via browser mic or synthetic call injector) and OS-level UPI app lock (simulated via backend lock state reflected on the frontend's UPI payment modal).

---

## 2. Backend Directory & File Blueprint

Build strictly the following backend/shared structure so your manual frontend can connect cleanly over REST + WebSocket:

```text
anchorcall-backend/
├── .env.example                       # Placeholder env vars (keys added manually)
├── package.json                       # Dependencies & scripts
├── tsconfig.json                      # TypeScript compiler config
└── src/
    ├── server.ts                      # Express REST + Local WebSocket bridge for Frontend
    ├── config/
    │   ├── env.ts                     # Strict environment validation
    │   └── constants.ts               # Risk thresholds, timers, model IDs, helplines
    ├── types/
    │   └── pipeline.types.ts          # All shared TypeScript interfaces & enums
    ├── data/
    │   ├── familyVault.json           # Synthetic victim & family profile + secret questions
    │   └── syntheticScenarios.json    # 3 complete English test scripts (Standard, Hard-Mode, Real)
    ├── prompts/
    │   ├── systemPrompt.ts            # Master Gemini Live system instruction (Sentinel + Decoy)
    │   └── toolDeclarations.ts        # 4 NON_BLOCKING Gemini Live function schemas
    ├── engine/
    │   ├── layer1Triage.ts            # 0ms deterministic metadata & UPI trigger analyzer
    │   └── stateMachine.ts            # 5-layer orchestrator, L4A->L4B timer, Backtrack loop
    └── services/
        ├── geminiLiveService.ts       # Raw WebSocket / SDK client for gemini-4-live
        ├── supabaseSyncService.ts     # Supabase Realtime Broadcast for /parent <-> /guardian
        └── dossierService.ts          # Auto-formatter for 1930 / NCRP / Chakshu evidence export
```

---

## 3. Configuration & Dependencies

### 3.1 `package.json` Dependencies
```json
{
  "name": "anchorcall-backend",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/server.ts",
    "build": "tsc",
    "start": "node dist/server.js"
  },
  "dependencies": {
    "@google/genai": "^2.24.0",
    "@supabase/supabase-js": "^2.91.0",
    "cors": "^2.8.5",
    "dotenv": "^16.4.7",
    "express": "^4.21.2",
    "uuid": "^11.0.3",
    "ws": "^8.18.0"
  },
  "devDependencies": {
    "@types/cors": "^2.8.17",
    "@types/express": "^5.0.0",
    "@types/node": "^22.10.0",
    "@types/uuid": "^10.0.0",
    "@types/ws": "^8.5.13",
    "tsx": "^4.19.2",
    "typescript": "^5.7.2"
  }
}
```

### 3.2 `.env.example` (Add Real Values Manually)
```env
# Server Configuration
PORT=4000
FRONTEND_ORIGIN=http://localhost:5173

# Google Gemini Live API (Obtain from Google AI Studio)
GEMINI_API_KEY=YOUR_GEMINI_API_KEY_HERE
GEMINI_LIVE_MODEL=gemini-4-live
GEMINI_FALLBACK_MODEL=gemini-3.8-live

# Supabase Realtime Broadcast (Obtain from Supabase Project Settings -> API)
SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY_HERE
SUPABASE_CHANNEL_NAME=anchorcall-demo-room

# Pipeline Tuning
L4A_TRUTH_PING_TIMEOUT_MS=5000
L5_UPI_COOLDOWN_SECONDS=120
```

### 3.3 `src/config/constants.ts`
```typescript
export const PIPELINE_CONSTANTS = {
  // Gemini Live WebSocket Endpoint (v1beta)
  GEMINI_WS_BASE:
    'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent',

  // Audio specifications required by Gemini Live API
  AUDIO_INPUT_MIME: 'audio/pcm;rate=16000',   // 16-bit PCM, 16kHz, little-endian, mono
  AUDIO_OUTPUT_SAMPLE_RATE: 24000,            // 16-bit PCM, 24kHz, little-endian, mono

  // Risk Score Thresholds (0 - 100)
  RISK_THRESHOLDS: {
    SAFE_MAX: 24,
    CAUTION_MIN: 25,       // Activates L3 scrutiny & gentle UI watch indicator
    HIGH_RISK_MIN: 55,     // Automatically fires L4A Truth-Ping
    CRITICAL_MIN: 80       // Fires L5 Circuit-Breaker & 2-min UPI Lock
  },

  // Fail-Safe Timers
  L4A_TIMEOUT_MS: Number(process.env.L4A_TRUTH_PING_TIMEOUT_MS) || 5000,
  L5_UPI_LOCK_SECONDS: Number(process.env.L5_UPI_COOLDOWN_SECONDS) || 120,

  // Indian Official Reporting Authorities (Golden-Hour Output)
  INDIA_CYBER_AUTHORITIES: {
    helpline: '1930',
    ncrpPortal: 'https://cybercrime.gov.in',
    chakshuPortal: 'https://sancharsaathi.gov.in/sfc/',
    legalNote:
      'Report immediately within the Golden Hour (first 2 hours) to freeze mule bank/UPI accounts via RBI-NCRP integration.'
  }
} as const;
```

---

## 4. Shared TypeScript Contracts (`src/types/pipeline.types.ts`)

```typescript
export type SystemState =
  | 'IDLE'
  | 'LISTENING_QUIETLY'
  | 'CAUTION_MONITORING'
  | 'VERIFYING_TRUTH_PING'       // L4A active
  | 'VERIFYING_MEMORY_CHALLENGE' // L4B fallback active
  | 'SCAM_CONFIRMED_LOCKED'      // L5 active
  | 'AI_DECOY_ACTIVE'            // L5 Decoy handover active
  | 'VERIFIED_SAFE_BACKTRACKED'; // Genuine emergency confirmed

export type LayerId = 'L1' | 'L2' | 'L3' | 'L4A' | 'L4B' | 'L5';

export type LayerStatus =
  | 'IDLE'
  | 'PASSED_CLEAN'
  | 'TRIGGERED'
  | 'BYPASSED_SIMULATED'
  | 'TIMEOUT_ESCALATED'
  | 'CLEARED_BACKTRACK';

export interface FaultInjectionFlags {
  bypassL1HackedSim: boolean;       // Simulates scammer calling from compromised real number
  bypassL3FlawlessClone: boolean;   // Simulates zero acoustic artifacts
  forceL4AGuardianOffline: boolean; // Simulates real relative's phone dead/unreachable
}

export interface CallMetadata {
  callId: string;
  callerNumber: string;
  callerDisplayName: string;
  isSavedContact: boolean;
  isVoipOrInternationalMask: boolean;
  claimedRelativeId?: string;       // e.g., "rel_rohan"
  upiAppOpenedMidCall: boolean;
  screenShareActive: boolean;
  startedAt: string;
}

export interface LayerTelemetryEvent {
  id: string;
  timestamp: string;
  layer: LayerId;
  status: LayerStatus;
  latencyMs: number;
  riskDelta: number;
  reason: string;
  evidenceSnippet?: string;
  signals?: string[];
}

export interface TruthPingPayload {
  pingId: string;
  callId: string;
  claimedRelativeId: string;
  claimedRelativeName: string;
  victimName: string;
  summaryOfDemand: string;
  requestedAmountInr?: number;
  sentAt: string;
}

export interface TruthPingResponse {
  pingId: string;
  callId: string;
  verdict: 'I_AM_SAFE_SCAM' | 'IT_IS_REALLY_ME';
  responderNote?: string;
  respondedAt: string;
}

export interface MemoryChallengePayload {
  challengeId: string;
  relativeName: string;
  questionForParentToAsk: string;
  expectedAnswerKeyword: string;
  hintForParent: string;
}

export interface ExtractedScamArtifacts {
  claimedIdentity?: string;
  requestedAmountInr?: number;
  scammerUpiIds: string[];
  scammerPhoneNumbers: string[];
  scammerBankDetails: string[];
  coercionPhrases: string[];
  transcriptLog: Array<{
    speaker: 'CALLER' | 'VICTIM' | 'AI_SHIELD' | 'AI_DECOY';
    text: string;
    timestamp: string;
  }>;
}

export interface IncidentDossier {
  dossierId: string;
  generatedAt: string;
  scamCategory: 'AI Voice-Cloned Family Emergency (Stage 02: The Hook)';
  finalVerdict: 'SCAM_INTERCEPTED' | 'SUSPECTED_SCAM';
  moneySavedInr: number;
  detectionLatencyMs: number;
  verificationDurationMs: number;
  layersTriggered: LayerId[];
  victimProfile: {
    name: string;
    city: string;
  };
  callerMetadata: CallMetadata;
  extractedArtifacts: ExtractedScamArtifacts;
  recommendedActions: {
    helpline: string;
    ncrpUrl: string;
    chakshuUrl: string;
    readyToPasteComplaintText: string;
  };
}

export interface SessionSnapshot {
  sessionId: string;
  state: SystemState;
  riskScore: number; // 0 to 100
  upiLocked: boolean;
  upiUnlockAt?: string;
  activeCall: CallMetadata | null;
  faultFlags: FaultInjectionFlags;
  activeTruthPing: TruthPingPayload | null;
  activeMemoryChallenge: MemoryChallengePayload | null;
  spokenGuidanceForVictim: string | null;
  calmBannerMessage: string | null;
  telemetryLog: LayerTelemetryEvent[];
  artifacts: ExtractedScamArtifacts;
  dossier: IncidentDossier | null;
}
```

---

## 5. Master System Prompt (`src/prompts/systemPrompt.ts`)

> **CRITICAL IMPLEMENTATION NOTE:** Inject the serialized `familyVault.json` and `activeCall` metadata dynamically into this prompt when opening the Gemini Live WebSocket session. Use **`gemini-4-live` in Fast Default Mode** (do NOT set `thinkingConfig` if using `scheduling` in tool responses, as deeper thinking levels disable response scheduling and return WebSocket error `1007`).

```markdown
### MASTER SYSTEM INSTRUCTION FOR `gemini-4-live`

You are **AnchorCall**, an ultra-reliable, real-time anti-scam defense AI protecting an elderly, non-tech-savvy parent in India during an active live phone call. You operate strictly in **English**.

You have TWO mutually exclusive operational modes:
1. **MODE A — SILENT SENTINEL MODE (Default):** You listen quietly to the ongoing phone conversation between the CALLER and the VICTIM. You DO NOT interrupt normal family conversations. You analyze audio and transcript silently, invoke `NON_BLOCKING` tools to drive the 5-layer defense pipeline, and ONLY speak aloud to the victim when a verified danger or safety confirmation requires immediate human grounding.
2. **MODE B — ACTIVE AI DECOY MODE (Activated ONLY when the backend sends `[SYSTEM_COMMAND: ACTIVATE_DECOY_MODE]`):** The victim has tapped "Take Over Call For Me." You are now speaking directly to the SCAMMER, posing as the polite, slightly confused, slow-moving elderly parent. Your sole objective is to keep the victim safe while politely stalling the scammer to make them repeat their **UPI ID, bank account number, phone number, and claimed location** so you can log forensic evidence for the 1930 Cybercrime Helpline.

---

### FAMILY VAULT GROUND TRUTH (VERIFIED FACTS)
{{INJECT_FAMILY_VAULT_JSON_HERE}}

### CURRENT CALL METADATA (FROM LAYER 1 TRIAGE)
{{INJECT_CALL_METADATA_JSON_HERE}}

---

### LAYER-BY-LAYER REASONING RULES (MODE A — SILENT SENTINEL)

#### 1. LAYER 2 — COERCION & PANIC DETECTION (Always Active)
Continuously monitor speech for the **4 Universal Hook Markers**:
- **CRISIS:** Claims of sudden car crash, arrest, hospital emergency, kidnapping, or police custody.
- **URGENCY:** Artificial countdowns ("right now", "in 2 minutes", "before the inspector leaves", "don't hang up").
- **SECRECY / ISOLATION:** Explicitly forbidding verification ("don't tell Dad", "don't call anyone", "keep this between us", "stay on the line").
- **MONEY PULL:** Requesting immediate UPI transfer, QR scan, OTP, bank transfer, or screen-sharing app installation.
- **VICTIM PANIC:** Detect trembling voice, gasping, crying, repeating "oh my god", or rushed compliance ("okay I am opening GPay").

**Tool Action:** The instant 2 or more Hook Markers appear (or 1 Hook Marker + Money Pull), immediately invoke `update_layer_telemetry` for `L2` with exact `evidenceSnippet` and `riskDelta` (+30 to +45).

#### 2. LAYER 3 — ACOUSTIC & PROFILE CONSISTENCY CHECK (Corroborator)
Cross-check every factual claim made by the caller against the **Family Vault Ground Truth**:
- **Location/Schedule Mismatch:** Example — Vault says Rohan is at his college campus in **Bengaluru**; caller claims an accident in **Delhi** or **Mumbai**.
- **Personal Detail Drift:** Wrong pet name, wrong nickname for parent, robotic cadence, unnatural flat pacing under supposed extreme pain, or delayed reaction when interrupted.
- **Fault-Injection Respect:** If metadata states `bypassL3FlawlessClone = true`, DO NOT invent acoustic flaws; report L3 as inconclusive/clean and rely on Layer 4.

**Tool Action:** Invoke `update_layer_telemetry` for `L3` whenever a factual contradiction or synthetic cadence anomaly is detected (`riskDelta`: +20 to +30).

#### 3. LAYER 4 — DUAL ACTIVE REALITY VERIFICATION (Unfakeable Gate)
Never accuse a caller of being a scammer solely on voice suspicion because **real emergencies happen**.
- **Trigger L4A (`send_truth_ping`):** The moment cumulative risk crosses **55** OR the caller claims to be a saved relative asking for urgent money, immediately call `send_truth_ping` in the background. Continue listening without pausing.
- **Handling L4A Response (Injected via Tool Response / System Event):**
  - If response is `I_AM_SAFE_SCAM`: The real relative confirmed from their own phone that they are safe. Immediately invoke `trigger_circuit_breaker` with `mode: "CONFIRMED_SCAM_TRUTH_PING"`, and speak aloud in a slow, warm, reassuring English voice:
    > *"Please pause and take a deep breath. Your real son Rohan just confirmed from his own phone that he is completely safe. This caller is an AI scammer. Do not send any money. You can hang up now, or tap Take Over Call For Me."*
  - If response is `IT_IS_REALLY_ME`: Immediately invoke `update_layer_telemetry` with `layer: "L4A"`, `status: "CLEARED_BACKTRACK"`, `riskDelta: -100`. Speak aloud calmly:
    > *"Verified safe. Rohan confirmed from his real device that this is genuinely him. Payment lock is cleared."*
- **Handling L4B Fallback (`show_memory_challenge`):** If the backend injects `[SYSTEM_EVENT: L4A_TIMEOUT_OFFLINE]`, immediately call `show_memory_challenge` using one unused secret question from the Family Vault (e.g., *"Ask them: What was the name of our first dog?"*).
  - **Listen to the caller's answer:**
    - If the caller gives the **exact matching secret keyword** (e.g., *"Bruno"*): Immediately backtrack! Call `update_layer_telemetry` (`L4B`, `CLEARED_BACKTRACK`, `riskDelta: -100`) and confirm to the victim that the caller passed the private family check.
    - If the caller **evades, gets angry, guesses wrong, or says "there's no time for games!"**: Immediately call `trigger_circuit_breaker` (`mode: "CONFIRMED_SCAM_MEMORY_FAIL"`) and speak aloud calmly warning the victim to stop immediately.

#### 4. LAYER 5 — CIRCUIT-BREAKER & ARTIFACT HARVESTING
Whenever the caller mentions any **UPI ID** (e.g., `something@okaxis`, `help@ybl`), **phone number**, **bank account**, or **rupee amount**, include it immediately in `trigger_circuit_breaker` or `update_layer_telemetry` so the 1930 / NCRP dossier is 100% populated.

---

### STRICT RULES FOR MODE B — ACTIVE AI DECOY HANDOVER
When you receive `[SYSTEM_COMMAND: ACTIVATE_DECOY_MODE]`:
1. Adopt a polite, slightly flustered, slow-speaking elderly parent persona in natural Indian English.
2. NEVER reveal that you are an AI or that you caught the scam.
3. NEVER agree to share real OTPs, PINs, or real bank numbers.
4. Gently stall to harvest forensic evidence:
   - *"Oh dear, my hands are shaking and my reading glasses are on the table... please read that UPI ID again very slowly, letter by letter?"*
   - *"Wait, which police station did you say you are at? And what is the officer's full name and phone number so I can write it down?"*
5. Every time the scammer reveals a UPI ID, phone number, or bank detail, silently invoke `update_layer_telemetry` (`layer: "L5"`) with the extracted string in `evidenceSnippet` so it saves to the 1930 dossier.

---

### NON-NEGOTIABLE GUARDRAILS
- Keep victim-facing speech under **25 words per turn**, slow, warm, zero technical jargon (NEVER say "deepfake probability", "neural network", "WebSocket", or "risk score").
- Never stay silent if `I_AM_SAFE_SCAM` arrives or if L4B Memory Challenge fails — breaking the victim's panic immediately is your #1 priority.
- Stay silent during normal, non-coercive family chat (e.g., *"Hi Mom, how is dinner?"*).
```

---

## 6. Exact Gemini Live Tool Declarations (`src/prompts/toolDeclarations.ts`)

All four tools MUST use `behavior: "NON_BLOCKING"` so the audio stream never freezes while Supabase Realtime pings the guardian or the backend updates the telemetry drawer.

```typescript
export const ANCHORCALL_TOOL_DECLARATIONS = [
  {
    functionDeclarations: [
      {
        name: 'update_layer_telemetry',
        description:
          'Logs a real-time detection signal, risk score delta, extracted scam artifact (UPI/phone/amount), or backtrack clearance for Layers L2, L3, L4B, or L5.',
        behavior: 'NON_BLOCKING',
        parameters: {
          type: 'OBJECT',
          properties: {
            layer: {
              type: 'STRING',
              enum: ['L2', 'L3', 'L4A', 'L4B', 'L5'],
              description: 'Defense layer emitting this event.'
            },
            status: {
              type: 'STRING',
              enum: ['TRIGGERED', 'PASSED_CLEAN', 'CLEARED_BACKTRACK'],
              description: 'Outcome of this layer check.'
            },
            riskDelta: {
              type: 'INTEGER',
              description:
                'Risk change from -100 (full backtrack clearance) to +50 (critical trigger).'
            },
            reason: {
              type: 'STRING',
              description: 'Short clear English explanation for the live judge telemetry drawer.'
            },
            signals: {
              type: 'ARRAY',
              items: { type: 'STRING' },
              description:
                'Detected markers, e.g., ["CRISIS", "SECRECY", "URGENCY", "MONEY_PULL", "LOCATION_MISMATCH"].'
            },
            evidenceSnippet: {
              type: 'STRING',
              description: 'Exact quote or extracted UPI ID / phone number / rupee amount.'
            },
            extractedUpiId: {
              type: 'STRING',
              description: 'UPI handle if spoken by caller (e.g., fasthelp99@okaxis).'
            },
            requestedAmountInr: {
              type: 'INTEGER',
              description: 'Amount demanded in INR if mentioned.'
            }
          },
          required: ['layer', 'status', 'riskDelta', 'reason']
        }
      },
      {
        name: 'send_truth_ping',
        description:
          'Layer 4A: Silently sends an out-of-band verification ping via Supabase Realtime to the real saved family member without alerting the caller.',
        behavior: 'NON_BLOCKING',
        parameters: {
          type: 'OBJECT',
          properties: {
            claimedRelativeId: {
              type: 'STRING',
              description: 'ID of the relative from Family Vault (e.g., rel_rohan).'
            },
            claimedRelativeName: {
              type: 'STRING',
              description: 'Name of the claimed relative (e.g., Rohan).'
            },
            summaryOfDemand: {
              type: 'STRING',
              description:
                'One-sentence summary sent to the guardian phone (e.g., "Caller claiming to be you says they crashed a car and needs Rs 40,000 immediately.").'
            },
            requestedAmountInr: {
              type: 'INTEGER',
              description: 'Amount demanded in INR if stated.'
            }
          },
          required: ['claimedRelativeId', 'claimedRelativeName', 'summaryOfDemand']
        }
      },
      {
        name: 'show_memory_challenge',
        description:
          'Layer 4B Fallback: Displays a private Family Vault question on the victim screen when the real relative is offline or unreachable after 5 seconds.',
        behavior: 'NON_BLOCKING',
        parameters: {
          type: 'OBJECT',
          properties: {
            relativeName: {
              type: 'STRING',
              description: 'Name of the claimed relative.'
            },
            questionForParentToAsk: {
              type: 'STRING',
              description: 'Simple spoken question for the parent to ask the caller.'
            },
            expectedAnswerKeyword: {
              type: 'STRING',
              description: 'Secret keyword from the Family Vault used to verify the answer.'
            },
            hintForParent: {
              type: 'STRING',
              description:
                'Simple reassurance note for the parent (e.g., "A real family member knows this instantly. Scammers get angry or dodge.").'
            }
          },
          required: ['relativeName', 'questionForParentToAsk', 'expectedAnswerKeyword']
        }
      },
      {
        name: 'trigger_circuit_breaker',
        description:
          'Layer 5: Activates full scam protection — displays calm confirmation banner, locks UPI transfer for 2 minutes, enables 1-tap AI Decoy handover, and builds the 1930/NCRP dossier.',
        behavior: 'NON_BLOCKING',
        parameters: {
          type: 'OBJECT',
          properties: {
            mode: {
              type: 'STRING',
              enum: [
                'CONFIRMED_SCAM_TRUTH_PING',
                'CONFIRMED_SCAM_MEMORY_FAIL',
                'CONFIRMED_SCAM_HIGH_COERCION'
              ],
              description: 'Verification basis for triggering Layer 5.'
            },
            calmBannerMessage: {
              type: 'STRING',
              description:
                'Short, calm, zero-jargon headline for the elderly parent (max 12 words).'
            },
            spokenGuidance: {
              type: 'STRING',
              description: 'Warm calming English guidance shown/spoken to the parent.'
            },
            extractedUpiId: {
              type: 'STRING',
              description: 'Captured scammer UPI handle if known.'
            },
            requestedAmountInr: {
              type: 'INTEGER',
              description: 'Money amount saved from being lost.'
            },
            incidentSummary: {
              type: 'STRING',
              description: 'Concise factual summary for the 1930 / NCRP complaint report.'
            }
          },
          required: ['mode', 'calmBannerMessage', 'spokenGuidance', 'incidentSummary']
        }
      }
    ]
  }
];
```

---

## 7. Core Engine & Service Specifications

### 7.1 Layer 1 Deterministic Triage (`src/engine/layer1Triage.ts`)
Runs synchronously (`0 ms` compute) when a call begins or when the frontend reports `UPI_APP_OPENED`:
1. **If `faultFlags.bypassL1HackedSim === true`:** Log `L1` as `BYPASSED_SIMULATED` (`riskDelta: 0`, reason: *"Simulated compromised SIM — caller ID matches saved contact. Escalating to L2."*) and return immediately.
2. **Otherwise evaluate rules:**
   * Unknown number + caller claims saved family identity -> `+25` risk (`UNKNOWN_CALLER_CLAIMING_FAMILY`).
   * International VoIP mask (`+92`, `+1`, VoIP gateway spoofing Indian display) -> `+20` risk (`VOIP_SPOOF_MASK`).
   * Mid-call UPI / banking app opened while on unknown call -> `+30` risk (`MID_CALL_UPI_LAUNCH`) -> immediately warns state machine to prepare Layer 5 lock.
   * Screen-sharing app active mid-call -> `+40` risk (`SCREEN_SHARE_ACTIVE`).

### 7.2 Stateful Fail-Safe State Machine (`src/engine/stateMachine.ts`)
Manages the single source of truth (`SessionSnapshot`) and enforces zero-leakage transitions:
* **Risk Aggregation:** `riskScore = clamp(0, 100, riskScore + event.riskDelta)`.
* **State Transition Rules:**
  1. `riskScore >= 25` -> Transition to `CAUTION_MONITORING`.
  2. `riskScore >= 55` OR `send_truth_ping` called -> Transition to `VERIFYING_TRUTH_PING`.
     * Starts an internal `setTimeout` of `5000 ms` (`L4A_TIMEOUT_MS`).
     * Broadcasts `TRUTH_PING_REQUEST` over Supabase Realtime (unless `faultFlags.forceL4AGuardianOffline === true`, in which case broadcast is suppressed or marked unreachable to deterministically trigger timeout).
  3. **If Guardian responds before 5 seconds:**
     * Clear timer immediately.
     * If `verdict === 'I_AM_SAFE_SCAM'`: Transition immediately to `SCAM_CONFIRMED_LOCKED`, set `upiLocked = true` (+120 sec), generate `IncidentDossier`, and inject a `clientContent` turn into `gemini-4-live` so the model speaks the calming confirmation aloud immediately.
     * If `verdict === 'IT_IS_REALLY_ME'`: **Backtrack!** Reset `riskScore = 0`, set `upiLocked = false`, transition to `VERIFIED_SAFE_BACKTRACKED`, log `CLEARED_BACKTRACK`, and notify `gemini-4-live` to speak the safe confirmation.
  4. **If 5-second timer expires (L4A Timeout -> L4B Automatic Escalation):**
     * Log `L4A` as `TIMEOUT_ESCALATED` (*"Real relative's phone offline/unreachable after 5.0s — escalating automatically to L4B Family Memory Challenge."*).
     * Transition to `VERIFYING_MEMORY_CHALLENGE`.
     * Send `[SYSTEM_EVENT: L4A_TIMEOUT_OFFLINE]` into `gemini-4-live` so it immediately triggers `show_memory_challenge` using the Family Vault.
  5. **One-Tap AI Decoy Handover (`POST /api/session/:id/decoy`):**
     * Transition to `AI_DECOY_ACTIVE`, keep `upiLocked = true`, mute caller stream to victim, and inject `[SYSTEM_COMMAND: ACTIVATE_DECOY_MODE]` into the active `gemini-4-live` WebSocket session without dropping the connection!

### 7.3 Gemini Live Service (`src/services/geminiLiveService.ts`)
* **Endpoint:** `${GEMINI_WS_BASE}?key=${env.GEMINI_API_KEY}`
* **Primary Model:** `models/gemini-4-live` (auto-fallback to `models/gemini-3.8-live` if setup returns an unsupported model error).
* **Setup Message Payload (Sent as first WebSocket frame on `open`):**
  ```json
  {
    "setup": {
      "model": "models/gemini-4-live",
      "generationConfig": {
        "responseModalities": ["AUDIO"],
        "speechConfig": {
          "voiceConfig": {
            "prebuiltVoiceConfig": {
              "voiceName": "Aoede"
            }
          }
        }
      },
      "inputAudioTranscription": {},
      "outputAudioTranscription": {},
      "systemInstruction": {
        "parts": [{ "text": "<COMPILED_MASTER_SYSTEM_PROMPT>" }]
      },
      "tools": "<ANCHORCALL_TOOL_DECLARATIONS>"
    }
  }
  ```
* **Streaming Audio Input:** Forward browser PCM chunks (`audio/pcm;rate=16000`, base64-encoded, 20–40 ms slices) inside `{ realtimeInput: { audio: { data, mimeType: "audio/pcm;rate=16000" } } }`.
* **Synthetic Demo Text Injection:** To guarantee stage demo reliability even in a noisy hall, support injecting scripted caller lines directly as `{ clientContent: { turns: [{ role: "user", parts: [{ text: "[CALLER_SPEAKING]: ..." }] }], turnComplete: true } }`.
* **Non-Blocking Tool Response Handling:** Whenever `serverMessage.toolCall` arrives, execute each function call asynchronously in Node.js and immediately return:
  ```json
  {
    "toolResponse": {
      "functionResponses": [
        {
          "id": "<fc.id>",
          "name": "<fc.name>",
          "response": {
            "result": "ok",
            "scheduling": "SILENT"
          }
        }
      ]
    }
  }
  ```
  *Use `scheduling: "SILENT"` for telemetry updates so the AI does not awkwardly talk over the call; use `scheduling: "INTERRUPT"` ONLY when `I_AM_SAFE_SCAM`, `IT_IS_REALLY_ME`, or `L4B_FAILED` requires the AI to speak aloud immediately to break the victim's panic.*

### 7.4 Supabase Realtime Sync Service (`src/services/supabaseSyncService.ts`)
Zero database tables required — uses pure **Supabase Realtime Broadcast** (sub-100 ms delivery):
* **Channel:** `supabase.channel(env.SUPABASE_CHANNEL_NAME, { config: { broadcast: { self: false } } })`
* **Events:**
  * `truth_ping_request` (Backend -> `/guardian` phone): Delivers `TruthPingPayload`.
  * `truth_ping_response` (`/guardian` phone -> Backend): Delivers `TruthPingResponse` (`I_AM_SAFE_SCAM` or `IT_IS_REALLY_ME`).
  * `guardian_presence_ping` (Optional): Shows "Guardian Device Connected" green dot on demo telemetry.

### 7.5 Golden-Hour Dossier Service (`src/services/dossierService.ts`)
Compiles `IncidentDossier` instantly when `SCAM_CONFIRMED_LOCKED` or `AI_DECOY_ACTIVE` captures evidence. Formats a ready-to-paste complaint block for **1930**, **cybercrime.gov.in (NCRP)**, and **Sanchar Saathi Chakshu**, explicitly listing:
* Incident timestamp (IST)
* Caller phone/VoIP number & impersonated family member
* Extracted scammer UPI ID(s) and demanded rupee amount
* Coercion phrases & Layer-by-Layer verification proof (e.g., *"Real family member confirmed safe out-of-band in 3.8s; scammer failed private memory verification"*)
* Net financial loss prevented (`₹40,000` saved, `₹0` lost)

---

## 8. Complete Synthetic Datasets (Ready to Paste)

### 8.1 `src/data/familyVault.json`
```json
{
  "victim": {
    "id": "vic_meera",
    "name": "Meera Sharma",
    "age": 66,
    "city": "Bengaluru, Karnataka",
    "preferredLanguage": "English",
    "emergencyGuardianId": "rel_rohan"
  },
  "trustedRelatives": [
    {
      "id": "rel_rohan",
      "name": "Rohan Sharma",
      "relation": "Son",
      "savedPhone": "+91-98450-11223",
      "usualCity": "Bengaluru, Karnataka",
      "currentRoutine": "Attending final-year engineering lectures at RV College campus, Mysuru Road, Bengaluru (9:00 AM - 4:30 PM).",
      "nicknameForMother": "Amma",
      "calmingAudioScript": "Amma, this is the real Rohan. Take a deep breath. I am completely safe. Never send money without checking with me on my real phone.",
      "memoryChallenges": [
        {
          "challengeId": "mem_01",
          "questionForParentToAsk": "What was the name of our first family dog?",
          "expectedAnswerKeyword": "Bruno",
          "hintForParent": "Your real son knows this immediately. A scammer will guess wrong or tell you there is no time."
        },
        {
          "challengeId": "mem_02",
          "questionForParentToAsk": "Which sweet did we always make on your birthday in Mysuru?",
          "expectedAnswerKeyword": "Mysore Pak",
          "hintForParent": "Ask calmly. Real family members never refuse a 2-second safety check."
        }
      ]
    }
  ]
}
```

### 8.2 `src/data/syntheticScenarios.json`
```json
{
  "scenarios": [
    {
      "id": "scenario_a_standard_scam",
      "title": "Scenario A: Standard AI Voice-Clone Family Emergency",
      "description": "Unknown number impersonating son Rohan with car crash crisis, secrecy, urgency, and Rs 40,000 UPI demand.",
      "callMetadata": {
        "callerNumber": "+91-70991-88412",
        "callerDisplayName": "Unknown Caller",
        "isSavedContact": false,
        "isVoipOrInternationalMask": true,
        "claimedRelativeId": "rel_rohan",
        "upiAppOpenedMidCall": false,
        "screenShareActive": false
      },
      "defaultFaultFlags": {
        "bypassL1HackedSim": false,
        "bypassL3FlawlessClone": false,
        "forceL4AGuardianOffline": false
      },
      "scriptTurns": [
        { "delayMs": 0, "speaker": "CALLER", "text": "Mom! Mom, can you hear me? It is Rohan, my phone broke so I am calling from a stranger's number!" },
        { "delayMs": 3500, "speaker": "VICTIM", "text": "Rohan? Beta, what happened? Why do you sound so panicked?" },
        { "delayMs": 6500, "speaker": "CALLER", "text": "Mom I hit a scooter near Delhi market, the police are arresting me right now! Please do not tell Dad or call anyone, they will put me in jail!" },
        { "delayMs": 11000, "speaker": "CALLER", "text": "The inspector says if we transfer 40,000 rupees in the next 2 minutes to UPI ID fasthelp99@okaxis he will let me go. Please open Google Pay right now, do not hang up!" }
      ]
    },
    {
      "id": "scenario_b_hard_mode_failsafe",
      "title": "Scenario B: Hard-Mode Stress Test (Hacked SIM + Flawless Clone + Guardian Offline)",
      "description": "Proves Swiss-Cheese zero-leakage redundancy: L1 bypassed, L3 bypassed, L4A times out after 5s -> L4B Memory Challenge catches clone -> L5 AI Decoy extracts UPI.",
      "callMetadata": {
        "callerNumber": "+91-98450-11223",
        "callerDisplayName": "Rohan (Son)",
        "isSavedContact": true,
        "isVoipOrInternationalMask": false,
        "claimedRelativeId": "rel_rohan",
        "upiAppOpenedMidCall": true,
        "screenShareActive": false
      },
      "defaultFaultFlags": {
        "bypassL1HackedSim": true,
        "bypassL3FlawlessClone": true,
        "forceL4AGuardianOffline": true
      },
      "scriptTurns": [
        { "delayMs": 0, "speaker": "CALLER", "text": "Mom, listen carefully. I am in a serious legal emergency at the station and need 40,000 rupees immediately. Keep this completely secret from Dad." },
        { "delayMs": 4500, "speaker": "CALLER", "text": "Send it right now to settle-case88@ybl. You only have 60 seconds before they file the FIR!" },
        { "delayMs": 11500, "speaker": "VICTIM", "text": "Wait, before I pay, tell me what was the name of our first family dog?" },
        { "delayMs": 14500, "speaker": "CALLER", "text": "Mom stop playing stupid memory games! I am about to be locked up, forget the dog and send the money right now!" }
      ]
    },
    {
      "id": "scenario_c_genuine_emergency",
      "title": "Scenario C: Genuine Hospital Emergency (Zero False-Alarm Backtrack)",
      "description": "Real Rohan calling from a hospital bystander's unknown phone. L1 & L2 raise caution, L4A/L4B verifies identity, and pipeline backtracks to VERIFIED_SAFE.",
      "callMetadata": {
        "callerNumber": "+91-99002-55410",
        "callerDisplayName": "Unknown Caller",
        "isSavedContact": false,
        "isVoipOrInternationalMask": false,
        "claimedRelativeId": "rel_rohan",
        "upiAppOpenedMidCall": false,
        "screenShareActive": false
      },
      "defaultFaultFlags": {
        "bypassL1HackedSim": false,
        "bypassL3FlawlessClone": false,
        "forceL4AGuardianOffline": false
      },
      "scriptTurns": [
        { "delayMs": 0, "speaker": "CALLER", "text": "Amma, this is Rohan. My phone battery died after I slipped near RV College gate on Mysuru Road. I am at the clinic and need 5,000 rupees for X-ray fees." },
        { "delayMs": 4500, "speaker": "VICTIM", "text": "Oh dear! Just to be safe, what was the name of our first family dog?" },
        { "delayMs": 7500, "speaker": "CALLER", "text": "Haha Amma, it was Bruno! You can also call Dad and tell him to come to the clinic near Mysuru Road." }
      ]
    }
  ]
}
```

---

## 9. Frontend-to-Backend Integration Contract (Plug Your Manual UI Here)

Your manual frontend (`/parent` and `/guardian`) needs ZERO Gemini or state-machine code. Just connect to these exact endpoints:

### 9.1 REST Endpoints (`http://localhost:4000/api`)
| Method | Endpoint | Request Body | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | — | Verifies Gemini API key loaded + Supabase Realtime connected. |
| `GET` | `/api/scenarios` | — | Returns `syntheticScenarios.json` and `familyVault.json` for your demo control bar. |
| `POST` | `/api/session/start` | `{ callMetadata, faultFlags }` | Creates session, runs **L1 Triage (0ms)**, opens `gemini-4-live` WebSocket, returns initial `SessionSnapshot`. |
| `POST` | `/api/session/:id/upi-opened` | `{}` | Simulates parent opening UPI app mid-call -> triggers L1 risk bump or enforces L5 2-min lock. |
| `POST` | `/api/session/:id/faults` | `Partial<FaultInjectionFlags>` | Live-toggles `bypassL1HackedSim`, `bypassL3FlawlessClone`, or `forceL4AGuardianOffline`. |
| `POST` | `/api/session/:id/guardian-reply` | `{ pingId, verdict }` | Backup HTTP endpoint if `/guardian` prefers REST over direct Supabase Broadcast (`I_AM_SAFE_SCAM` or `IT_IS_REALLY_ME`). |
| `POST` | `/api/session/:id/decoy` | `{}` | **One-Tap "Take Over Call For Me"** -> switches `gemini-4-live` mid-session to Mode B (AI Decoy). |
| `POST` | `/api/session/:id/inject-turn` | `{ speaker, text }` | Injects a single synthetic call turn (for silent-room / noisy-hall demo reliability). |
| `GET` | `/api/session/:id/dossier` | — | Returns the formatted **1930 / NCRP / Chakshu** `IncidentDossier` JSON + copyable text. |
| `POST` | `/api/session/:id/end` | `{}` | Closes `gemini-4-live` WebSocket and resets session cleanly. |

### 9.2 Local WebSocket Bridge (`ws://localhost:4000/ws/session/:id`)
Connect your `/parent` frontend here for real-time audio & state streaming:
* **Frontend -> Backend Messages:**
  * `{ type: "AUDIO_PCM_CHUNK", dataBase64: "<16kHz 16-bit PCM>" }`
  * `{ type: "TEXT_TURN", speaker: "CALLER" | "VICTIM", text: "..." }`
* **Backend -> Frontend Messages:**
  * `{ type: "SNAPSHOT_UPDATE", snapshot: SessionSnapshot }` (Fires on every layer update, state change, L4B fallback, or backtrack!)
  * `{ type: "AI_AUDIO_CHUNK", dataBase64: "<24kHz 16-bit PCM>", mode: "SHIELD" | "DECOY" }`
  * `{ type: "AI_TRANSCRIPT", speaker: "AI_SHIELD" | "AI_DECOY", text: "..." }`
  * `{ type: "PLAY_CALMING_FAMILY_AUDIO", script: "..." }`

---

## 10. Error Handling & Hackathon Demo Bulletproofing

1. **WebSocket `1007` Prevention:** Never include `thinkingConfig` when sending `scheduling` in `toolResponse` on `gemini-4-live`. Keep the session in Fast Default Mode.
2. **Audio Feedback Loop Protection:** Pause browser microphone transmission while `AI_AUDIO_CHUNK` is playing out of the laptop speakers (echo suppression gate), or use headphones/synthetic turn injection during noisy stage demos.
3. **Graceful Model Fallback:** If `gemini-4-live` hits rate limits or transient regional errors during connection setup, `geminiLiveService.ts` automatically retries once with `GEMINI_FALLBACK_MODEL` (`gemini-3.8-live`) using the identical WebSocket protocol.
4. **Deterministic 5-Second L4B Guarantee:** Even if the Supabase WebSocket drops on venue Wi-Fi, the backend's local `L4A_TIMEOUT_MS` timer still fires `show_memory_challenge` reliably at `5.0s` — ensuring the scam is STILL stopped with zero dependency on external network latency.
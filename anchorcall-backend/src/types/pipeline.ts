export type LayerId = 'L1' | 'L2' | 'L3' | 'L4A' | 'L4B' | 'L5';

export type LayerStatus =
  | 'IDLE'
  | 'MONITORING'
  | 'CLEAN'
  | 'CAUTION'
  | 'TRIGGERED'
  | 'BYPASSED'
  | 'TIMEOUT_FALLBACK'
  | 'VERIFIED_SAFE'
  | 'BLOCKED';

export type SessionState =
  | 'LISTENING'
  | 'CAUTION'
  | 'VERIFYING_L4A'
  | 'VERIFYING_L4B'
  | 'SCAM_CONFIRMED'
  | 'DECOY_ACTIVE'
  | 'VERIFIED_SAFE';

export type ScenarioId =
  | 'SCENARIO_A_VOICE_CLONE'
  | 'SCENARIO_B_HARD_MODE'
  | 'SCENARIO_C_GENUINE_EMERGENCY';

export interface FaultInjectionConfig {
  bypassL1HackedSim: boolean;
  bypassL3FlawlessDeepfake: boolean;
  l4aRelativeOffline: boolean;
}

export interface CallMetadata {
  callerNumber: string;
  claimedRelativeId: string;
  isVoip: boolean;
  isKnownContactNumber: boolean;
  callHourLocal: number;
  upiAppOpenedMidCall: boolean;
}

export interface TranscriptEntry {
  id: string;
  timestamp: string;
  speaker: 'CALLER' | 'VICTIM' | 'AI_GUARDIAN' | 'AI_DECOY' | 'SYSTEM';
  text: string;
  latencyMs?: number;
}

export interface LayerTelemetry {
  layer: LayerId;
  name: string;
  status: LayerStatus;
  riskContribution: number;
  latencyMs: number;
  reasons: string[];
  lastUpdated: string;
}

export interface ExtractedEntities {
  upiIds: string[];
  phoneNumbers: string[];
  amountsInr: string[];
  claimedLocations: string[];
  claimedAuthorities: string[];
}

export interface MemoryChallengeState {
  questionId: string;
  promptForParent: string;
  expectedAnswers: string[];
  attempts: number;
  status: 'PENDING' | 'PASSED' | 'FAILED';
  submittedAnswer?: string;
}

export interface TruthPingState {
  pingId: string;
  targetRelativeName: string;
  targetPhone: string;
  summary: string;
  sentAt: string;
  expiresAt: string;
  status: 'PENDING' | 'CONFIRMED_SAFE_SCAM' | 'CONFIRMED_REAL_EMERGENCY' | 'TIMED_OUT';
  respondedAt?: string;
}

export interface UpiLockState {
  locked: boolean;
  reason: string;
  lockedAt?: string;
  unlocksAt?: string;
  blockedAttempts: number;
}

export interface CybercrimeReport1930 {
  reportId: string;
  generatedAt: string;
  helpline: '1930';
  portal: 'https://cybercrime.gov.in';
  chakshuPortal: 'https://sancharsaathi.gov.in/sfc/';
  scamCategory: 'AI Voice-Cloned Family Emergency Impersonation';
  attackStage: 'Stage 02 - The Hook';
  victimName: string;
  impersonatedRelative: string;
  callerNumber: string;
  extractedEntities: ExtractedEntities;
  triggeredLayers: LayerId[];
  financialLossInr: 0;
  incidentSummary: string;
  keyTranscriptEvidence: TranscriptEntry[];
}

export interface VictimUiDirective {
  ringColor: 'CALM_BLUE' | 'AMBER_CHECK' | 'GREEN_SAFE' | 'RED_SCAM_STOPPED' | 'PURPLE_DECOY';
  headline: string;
  subtext: string;
  spokenGuidanceEnglish: string;
  primaryButtons: Array<{
    action: 'VERIFY_FAMILY' | 'TAKE_OVER_DECOY' | 'HANG_UP_AND_REPORT' | 'UNLOCK_EMERGENCY';
    label: string;
  }>;
}

export interface PipelineSession {
  sessionId: string;
  createdAt: string;
  state: SessionState;
  riskScore: number; // 0 to 100
  mode: 'GUARDIAN_SILENT' | 'DECOY_HANDOVER';
  callMetadata: CallMetadata;
  faults: FaultInjectionConfig;
  layers: Record<LayerId, LayerTelemetry>;
  coercionFlags: {
    crisis: boolean;
    urgency: boolean;
    secrecy: boolean;
    moneyPull: boolean;
    victimPanic: boolean;
  };
  truthPing?: TruthPingState;
  memoryChallenge?: MemoryChallengeState;
  upiLock: UpiLockState;
  extractedEntities: ExtractedEntities;
  transcript: TranscriptEntry[];
  victimDirective: VictimUiDirective;
  geminiConnected: boolean;
  geminiModelActive: string;
  backtrackCount: number;
  audioProvenance: {
    source: 'NO_AUDIO' | 'LIVE_MIC_UNVERIFIED' | 'SYNTHETIC_FIXTURE';
    status: 'WAITING' | 'LIVE_SIGNAL_REVIEW' | 'FIXTURE_HASH_VERIFIED';
    chunksReceived: number;
    rollingSha256: string;
    fixtureSha256?: string;
    note: string;
  };
}

export interface WsServerEvent {
  type:
    | 'SESSION_SNAPSHOT'
    | 'TELEMETRY_UPDATE'
    | 'TRANSCRIPT_APPEND'
    | 'TRUTH_PING_DISPATCHED'
    | 'MEMORY_CHALLENGE_PROMPT'
    | 'CIRCUIT_BREAKER_ENGAGED'
    | 'BACKTRACK_CLEARED'
    | 'AI_AUDIO_CHUNK'
    | 'AI_INTERRUPTED'
    | 'ERROR';
  sessionId: string;
  timestamp: string;
  payload: unknown;
}

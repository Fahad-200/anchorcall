import crypto from 'node:crypto';
import WebSocket from 'ws';
import {
  SYNTHETIC_FAMILY_VAULT,
  SYNTHETIC_SCENARIOS,
  type RelativeProfile,
} from '../data/familyVault';
import { evaluateLayer1Triage } from '../layers/layer1Triage';
import { applyGeminiLayer2Signal, evaluateLayer2Transcript } from '../layers/layer2Coercion';
import { evaluateLayer3Consistency } from '../layers/layer3Consistency';
import {
  applyBacktrackToVerifiedSafe,
  createMemoryChallenge,
  createTruthPing,
  verifyMemoryAnswer,
} from '../layers/layer4RealityGate';
import {
  checkUpiPaymentGuard,
  engageLayer5CircuitBreaker,
  extractEntitiesFromText,
  generate1930Dossier,
} from '../layers/layer5CircuitBreaker';
import { GeminiLiveBridge } from '../services/geminiLiveService';
import type { GuardianReplyPayload, ValkeyService } from '../services/valkeyService';
import type {
  CallMetadata,
  FaultInjectionConfig,
  LayerId,
  LayerTelemetry,
  PipelineSession,
  ScenarioId,
  TranscriptEntry,
  WsServerEvent,
} from '../types/pipeline';

interface ManagedSession {
  data: PipelineSession;
  relative: RelativeProfile;
  gemini: GeminiLiveBridge;
  l4aTimer?: NodeJS.Timeout;
  scenarioTimers: NodeJS.Timeout[];
  clients: Set<{ ws: WebSocket; role: 'parent' | 'guardian' }>;
  eventListeners: Set<(event: WsServerEvent) => void>;
}

export class PipelineOrchestrator {
  private sessions = new Map<string, ManagedSession>();
  private guardianClients = new Set<WebSocket>();
  private valkey: ValkeyService;
  private l4aTimeoutMs: number;
  private l5CooldownSeconds: number;

  constructor(valkey: ValkeyService) {
    this.valkey = valkey;
    this.l4aTimeoutMs = Number(process.env.L4A_TRUTH_PING_TIMEOUT_MS) || 5000;
    this.l5CooldownSeconds = Number(process.env.L5_UPI_COOLDOWN_SECONDS) || 120;
  }

  public async createSession(options?: {
    scenarioId?: ScenarioId;
    callMetadata?: Partial<CallMetadata>;
    faults?: Partial<FaultInjectionConfig>;
    connectGemini?: boolean;
  }): Promise<PipelineSession> {
    const scenario = options?.scenarioId ? SYNTHETIC_SCENARIOS[options.scenarioId] : undefined;
    const relativeId = options?.callMetadata?.claimedRelativeId ?? scenario?.callMetadata.claimedRelativeId ?? 'rohan';
    const relative = SYNTHETIC_FAMILY_VAULT.relatives[relativeId] ?? SYNTHETIC_FAMILY_VAULT.relatives.rohan;

    const sessionId = `sess_${crypto.randomBytes(4).toString('hex')}`;
    const nowIso = new Date().toISOString();

    const callMetadata: CallMetadata = {
      callerNumber: '+91-70991-00412 (VoIP)',
      claimedRelativeId: relative.id,
      isVoip: true,
      isKnownContactNumber: false,
      callHourLocal: 14,
      upiAppOpenedMidCall: false,
      ...scenario?.callMetadata,
      ...options?.callMetadata,
    };

    const faults: FaultInjectionConfig = {
      bypassL1HackedSim: false,
      bypassL3FlawlessDeepfake: false,
      l4aRelativeOffline: false,
      ...scenario?.defaultFaults,
      ...options?.faults,
    };

    const initialLayer = (layer: LayerId, name: string): LayerTelemetry => ({
      layer,
      name,
      status: 'MONITORING',
      riskContribution: 0,
      latencyMs: 0,
      reasons: ['Initialized and standing by.'],
      lastUpdated: nowIso,
    });

    const data: PipelineSession = {
      sessionId,
      createdAt: nowIso,
      state: 'LISTENING',
      riskScore: 0,
      mode: 'GUARDIAN_SILENT',
      callMetadata,
      faults,
      layers: {
        L1: evaluateLayer1Triage(callMetadata, relative, faults),
        L2: initialLayer('L2', 'Coercion & Panic Engine'),
        L3: initialLayer('L3', 'Acoustic & Profile Consistency'),
        L4A: initialLayer('L4A', 'Truth-Ping (Out-of-Band 2FA)'),
        L4B: initialLayer('L4B', 'Offline Memory Challenge Fallback'),
        L5: initialLayer('L5', 'Circuit-Breaker & Money Lock'),
      },
      coercionFlags: {
        crisis: false,
        urgency: false,
        secrecy: false,
        moneyPull: false,
        victimPanic: false,
      },
      upiLock: {
        locked: false,
        reason: 'Normal call - no threat detected.',
        blockedAttempts: 0,
      },
      extractedEntities: {
        upiIds: [],
        phoneNumbers: [callMetadata.callerNumber],
        amountsInr: [],
        claimedLocations: [],
        claimedAuthorities: [],
      },
      transcript: [],
      victimDirective: {
        ringColor: 'CALM_BLUE',
        headline: 'AnchorCall Shield Active',
        subtext: 'Listening quietly in the background to keep you safe.',
        spokenGuidanceEnglish: '',
        primaryButtons: [{ action: 'VERIFY_FAMILY', label: 'Check With Family Now' }],
      },
      geminiConnected: false,
      geminiModelActive: 'pending',
      backtrackCount: 0,
      audioProvenance: {
        source: 'NO_AUDIO',
        status: 'WAITING',
        chunksReceived: 0,
        rollingSha256: '',
        note: 'No audio has arrived. Live audio remains unverified unless a trusted source watermark is available.',
      },
    };

    data.riskScore = this.recalculateRiskScore(data);

    const gemini = new GeminiLiveBridge({
      onToolCall: (name, args) => this.handleGeminiToolCall(sessionId, name, args),
      onInputTranscript: (text) => this.ingestUtterance(sessionId, 'CALLER', text),
      onOutputTranscript: (text) => {
        const managed = this.sessions.get(sessionId);
        if (!managed) return;
        const speaker = managed.data.mode === 'DECOY_HANDOVER' ? 'AI_DECOY' : 'AI_GUARDIAN';
        this.appendTranscript(managed, speaker, text);
      },
      onAudioChunkBase64: (chunk) => {
        const managed = this.sessions.get(sessionId);
        if (managed?.data.mode === 'DECOY_HANDOVER') {
          const event: WsServerEvent = { type: 'AI_AUDIO_CHUNK', sessionId, timestamp: new Date().toISOString(), payload: { mimeType: 'audio/pcm;rate=24000', data: chunk } };
          for (const client of managed.clients) if (client.role === 'parent') this.sendToSocket(client.ws, event);
        }
      },
      onInterrupted: () => {
        const managed = this.sessions.get(sessionId);
        if (managed) this.emit(managed, 'AI_INTERRUPTED', {});
      },
      onStatusChange: (connected, model) => {
        data.geminiConnected = connected;
        data.geminiModelActive = model;
        const managed = this.sessions.get(sessionId);
        if (managed) this.emitSnapshot(managed);
      },
    });

    const managed: ManagedSession = {
      data,
      relative,
      gemini,
      scenarioTimers: [],
      clients: new Set(),
      eventListeners: new Set(),
    };
    this.sessions.set(sessionId, managed);
    void this.valkey.saveSession(sessionId, data).catch((error: unknown) => console.warn('[Valkey] Initial session persistence skipped:', error));

    if (options?.connectGemini !== false) {
      await gemini.connect(SYNTHETIC_FAMILY_VAULT.parentName, relative);
    }

    return data;
  }

  public getSession(sessionId: string): PipelineSession | undefined {
    return this.sessions.get(sessionId)?.data;
  }

  public registerWsClient(sessionId: string, ws: WebSocket, role: 'parent' | 'guardian'): boolean {
    const managed = this.sessions.get(sessionId);
    if (!managed) return false;
    const entry = { ws, role };
    managed.clients.add(entry);
    ws.on('close', () => managed.clients.delete(entry));
    this.sendToSocket(ws, {
      type: 'SESSION_SNAPSHOT',
      sessionId,
      timestamp: new Date().toISOString(),
      payload: managed.data,
    });
    return true;
  }

  public registerGuardianWsClient(ws: WebSocket): void {
    this.guardianClients.add(ws);
    ws.on('close', () => this.guardianClients.delete(ws));
    const pending = [...this.sessions.values()].reverse().find((managed) => managed.data.truthPing?.status === 'PENDING');
    if (pending?.data.truthPing) {
      this.sendToSocket(ws, { type: 'TRUTH_PING_DISPATCHED', sessionId: pending.data.sessionId, timestamp: new Date().toISOString(), payload: pending.data.truthPing });
    }
  }

  public resetSession(sessionId: string): boolean {
    const managed = this.sessions.get(sessionId);
    if (!managed) return false;
    if (managed.l4aTimer) clearTimeout(managed.l4aTimer);
    for (const timer of managed.scenarioTimers) clearTimeout(timer);
    managed.gemini.close();
    for (const client of managed.clients) {
      try { client.ws.close(1000, 'Session reset'); } catch { /* socket already closed */ }
    }
    managed.eventListeners.clear();
    managed.clients.clear();
    this.sessions.delete(sessionId);
    void this.valkey.deleteSessionData(sessionId).catch((error: unknown) => console.warn('[Valkey] Session cleanup skipped:', error));
    return true;
  }

  public handleUpiLockExpired(sessionId: string): void {
    const managed = this.sessions.get(sessionId);
    if (!managed) return;
    managed.data.upiLock.locked = false;
    managed.data.upiLock.reason = 'The 120-second safety cooldown expired.';
    if (managed.data.state === 'SCAM_CONFIRMED' || managed.data.state === 'DECOY_ACTIVE') managed.data.state = 'CAUTION';
    this.appendTranscript(managed, 'SYSTEM', '[L5] UPI safety cooldown expired.');
    this.emitSnapshot(managed);
  }

  public registerEventListener(sessionId: string, listener: (event: WsServerEvent) => void): (() => void) | undefined {
    const managed = this.sessions.get(sessionId);
    if (!managed) return undefined;
    managed.eventListeners.add(listener);
    return () => managed.eventListeners.delete(listener);
  }

  public streamPcmAudio(sessionId: string, base64Pcm16k: string): void {
    const managed = this.sessions.get(sessionId);
    if (!managed) return;
    const audioBytes = Buffer.from(base64Pcm16k, 'base64');
    if (audioBytes.length === 0) return;
    const audio = managed.data.audioProvenance;
    audio.source = audio.source === 'SYNTHETIC_FIXTURE' ? 'SYNTHETIC_FIXTURE' : 'LIVE_MIC_UNVERIFIED';
    audio.status = audio.source === 'SYNTHETIC_FIXTURE' ? 'FIXTURE_HASH_VERIFIED' : 'LIVE_SIGNAL_REVIEW';
    audio.chunksReceived += 1;
    audio.rollingSha256 = crypto.createHash('sha256').update(audio.rollingSha256).update(audioBytes).digest('hex');
    audio.note = audio.source === 'SYNTHETIC_FIXTURE'
      ? 'This sample is a known synthetic demo fixture. The manifest hash identifies the file; Gemini still evaluates its content.'
      : 'Live PCM is fingerprinted for session integrity and sent to Gemini for acoustic review. No universal AI watermark is claimed.';
    if (audio.chunksReceived === 1 || audio.chunksReceived % 10 === 0) this.emitSnapshot(managed);
    managed.gemini.sendPcmAudioChunk(base64Pcm16k);
  }

  public endPcmAudioStream(sessionId: string): boolean {
    const managed = this.sessions.get(sessionId);
    if (!managed) return false;
    managed.gemini.endPcmAudioStream();
    return true;
  }

  public markSyntheticAudio(sessionId: string, fixtureSha256?: string): PipelineSession | undefined {
    const managed = this.sessions.get(sessionId);
    if (!managed) return undefined;
    managed.data.audioProvenance = {
      source: 'SYNTHETIC_FIXTURE',
      status: 'FIXTURE_HASH_VERIFIED',
      chunksReceived: 0,
      rollingSha256: '',
      fixtureSha256,
      note: 'Known synthetic demo audio; AnchorMark records its manifest fingerprint. This is a provenance label, not a general AI voice detector.',
    };
    this.emitSnapshot(managed);
    return managed.data;
  }

  public updateFaults(sessionId: string, patch: Partial<FaultInjectionConfig>): PipelineSession | undefined {
    const managed = this.sessions.get(sessionId);
    if (!managed) return undefined;

    managed.data.faults = { ...managed.data.faults, ...patch };
    managed.data.layers.L1 = evaluateLayer1Triage(
      managed.data.callMetadata,
      managed.relative,
      managed.data.faults
    );
    if (managed.data.faults.bypassL3FlawlessDeepfake) {
      managed.data.layers.L3 = evaluateLayer3Consistency(managed.data, managed.relative, '');
    }
    managed.data.riskScore = this.recalculateRiskScore(managed.data);
    this.emitSnapshot(managed);
    return managed.data;
  }

  public notifyUpiOpenedMidCall(sessionId: string): PipelineSession | undefined {
    const managed = this.sessions.get(sessionId);
    if (!managed) return undefined;

    managed.data.callMetadata.upiAppOpenedMidCall = true;
    managed.data.layers.L1 = evaluateLayer1Triage(
      managed.data.callMetadata,
      managed.relative,
      managed.data.faults
    );
    managed.data.riskScore = this.recalculateRiskScore(managed.data);
    this.appendTranscript(managed, 'SYSTEM', '[L1 Monitor] Victim opened UPI payment app during active call.');
    this.emitSnapshot(managed);
    return managed.data;
  }

  /** Core real-time utterance processor (runs L2 + L3 + Entity Extraction + L4 escalation) */
  public ingestUtterance(
    sessionId: string,
    speaker: 'CALLER' | 'VICTIM',
    text: string,
    simulatedTurnLagMs?: number
  ): PipelineSession | undefined {
    const managed = this.sessions.get(sessionId);
    if (!managed) return undefined;

    this.appendTranscript(managed, speaker, text, simulatedTurnLagMs);

    // Forward synthetic text into live Gemini session if connected
    if (managed.data.geminiConnected) {
      managed.gemini.sendContextTurn(`[${speaker} SAYS]: ${text}`, managed.data.mode === 'DECOY_HANDOVER');
    }

    // Harvest forensic entities continuously (UPI IDs, phones, amounts, authorities)
    extractEntitiesFromText(managed.data.extractedEntities, text);

    // If L4B Memory Challenge is active and CALLER responds, verify immediately!
    if (
      speaker === 'CALLER' &&
      managed.data.state === 'VERIFYING_L4B' &&
      managed.data.memoryChallenge?.status === 'PENDING'
    ) {
      const dodged = /\b(stupid|waste|wasting time|why are you asking|shut up|just send)\b/i.test(text);
      this.submitMemoryAnswer(sessionId, text, dodged);
      return managed.data;
    }

    // Evaluate Layer 2 (Coercion & Panic)
    const l2Result = evaluateLayer2Transcript(managed.data, speaker, text);
    managed.data.layers.L2 = l2Result.telemetry;

    // Evaluate Layer 3 (Acoustic & Family Vault Consistency)
    if (speaker === 'CALLER') {
      managed.data.layers.L3 = evaluateLayer3Consistency(
        managed.data,
        managed.relative,
        text,
        simulatedTurnLagMs
      );
    }

    managed.data.riskScore = this.recalculateRiskScore(managed.data);

    // Escalate to Layer 4A Truth-Ping if L2 crossed threshold and we haven't verified yet
    if (
      l2Result.shouldEscalateToL4 &&
      (managed.data.state === 'LISTENING' || managed.data.state === 'CAUTION')
    ) {
      void this.triggerLayer4ATruthPing(
        managed,
        `Caller claiming to be ${managed.relative.name} is pressuring for urgent money transfer.`
      );
    } else if (managed.data.state === 'LISTENING' && managed.data.riskScore >= 25) {
      managed.data.state = 'CAUTION';
      managed.data.victimDirective = {
        ringColor: 'AMBER_CHECK',
        headline: 'Hold On - Checking Call Safety',
        subtext: 'Stay calm. Do not rush to send money while we check.',
        spokenGuidanceEnglish: 'Take a slow breath. AnchorCall is checking this call for you.',
        primaryButtons: [
          { action: 'VERIFY_FAMILY', label: 'Verify With Family Now' },
          { action: 'TAKE_OVER_DECOY', label: 'Take Over Call For Me' },
        ],
      };
    }

    this.emit(managed, 'TELEMETRY_UPDATE', {
      state: managed.data.state,
      riskScore: managed.data.riskScore,
      layers: managed.data.layers,
      extractedEntities: managed.data.extractedEntities,
      victimDirective: managed.data.victimDirective,
    });
    return managed.data;
  }

  /** Layer 4A: Out-of-band Truth-Ping + automatic 5s watchdog fallback to Layer 4B */
  public async triggerLayer4ATruthPing(managed: ManagedSession, summary: string): Promise<void> {
    if (managed.data.truthPing && managed.data.truthPing.status === 'PENDING') return;

    const ping = createTruthPing(managed.relative, summary, this.l4aTimeoutMs);
    managed.data.truthPing = ping;
    managed.data.state = 'VERIFYING_L4A';
    managed.data.upiLock = {
      locked: true,
      reason: 'UPI temporarily paused during 5-second family identity check.',
      lockedAt: new Date().toISOString(),
      blockedAttempts: managed.data.upiLock.blockedAttempts,
    };

    managed.data.layers.L4A = {
      layer: 'L4A',
      name: 'Truth-Ping (Out-of-Band 2FA)',
      status: 'TRIGGERED',
      riskContribution: 15,
      latencyMs: 42,
      reasons: [
        `Silent Truth-Ping (${ping.pingId}) dispatched to ${managed.relative.name}'s real phone (${managed.relative.savedPhone}).`,
        `Watchdog armed: auto-escalating to L4B Memory Challenge in ${this.l4aTimeoutMs / 1000}s if unreachable.`,
      ],
      lastUpdated: new Date().toISOString(),
    };

    managed.data.victimDirective = {
      ringColor: 'AMBER_CHECK',
      headline: `Checking With Real ${managed.relative.name}...`,
      subtext: 'We silently pinged his real phone. Pause for 5 seconds before doing anything.',
      spokenGuidanceEnglish: `Wait just five seconds. We are checking directly with ${managed.relative.name}'s real phone right now.`,
      primaryButtons: [{ action: 'TAKE_OVER_DECOY', label: 'I Am Scared - Take Over Call' }],
    };

    // Publish Truth-Ping through Valkey Pub/Sub and relay it to Guardian WebSockets (unless offline fault is enabled)
    if (!managed.data.faults.l4aRelativeOffline) {
      await this.valkey.broadcastTruthPing({
        sessionId: managed.data.sessionId,
        pingId: ping.pingId,
        targetRelativeName: managed.relative.name,
        summary,
        expiresAt: ping.expiresAt,
      });
      this.emit(managed, 'TRUTH_PING_DISPATCHED', ping);
    } else {
      this.appendTranscript(
        managed,
        'SYSTEM',
        `[L4A Fault Injection] ${managed.relative.name}'s real phone is OFFLINE. Watchdog will fail over to L4B in ${this.l4aTimeoutMs / 1000}s.`
      );
    }

    this.emitSnapshot(managed);

    // Real watchdog timer -> auto-triggers L4B Memory Challenge if L4A doesn't reply in time
    if (managed.l4aTimer) clearTimeout(managed.l4aTimer);
    managed.l4aTimer = setTimeout(() => {
      if (managed.data.truthPing?.status === 'PENDING') {
        this.escalateToLayer4BMemoryChallenge(managed);
      }
    }, this.l4aTimeoutMs);
  }

  /** Layer 4A Reply Handler (from Valkey Pub/Sub, WebSocket, or HTTP) */
  public handleGuardianReply(payload: GuardianReplyPayload): PipelineSession | undefined {
    const managed = this.sessions.get(payload.sessionId);
    if (!managed) return undefined;

    const pingStatus = managed.data.truthPing?.status;
    if (pingStatus !== 'PENDING' && !(pingStatus === 'TIMED_OUT' && managed.data.state === 'VERIFYING_L4B')) return undefined;
    if (managed.data.truthPing && payload.pingId !== managed.data.truthPing.pingId) return undefined;

    if (managed.l4aTimer) {
      clearTimeout(managed.l4aTimer);
      managed.l4aTimer = undefined;
    }

    const nowIso = new Date().toISOString();
    if (managed.data.truthPing) {
      managed.data.truthPing.respondedAt = nowIso;
      managed.data.truthPing.status =
        payload.decision === 'I_AM_SAFE_SCAM'
          ? 'CONFIRMED_SAFE_SCAM'
          : 'CONFIRMED_REAL_EMERGENCY';
    }

    if (payload.decision === 'I_AM_SAFE_SCAM') {
      const reason = `${managed.relative.name} tapped "I AM SAFE - IT'S A SCAM" from his real phone.`;
      managed.data.layers.L4A = {
        ...managed.data.layers.L4A,
        status: 'BLOCKED',
        riskContribution: 100,
        reasons: [reason],
        lastUpdated: nowIso,
      };
      engageLayer5CircuitBreaker(managed.data, managed.relative, reason, this.l5CooldownSeconds);
      this.appendTranscript(managed, 'SYSTEM', `[L4A -> L5] ${reason} UPI locked!`);
      if (managed.data.geminiConnected) {
        managed.gemini.sendContextTurn(
          `[SYSTEM_ALERT]: L4A confirmed SCAM. ${reason} Speak 2 calm, clear sentences telling ${SYNTHETIC_FAMILY_VAULT.parentName} to hang up immediately because ${managed.relative.name} is completely safe.`,
          true
        );
      }
      this.emit(managed, 'CIRCUIT_BREAKER_ENGAGED', managed.data);
    } else {
      const reason = `${managed.relative.name} verified "IT IS REALLY ME" on his real device.`;
      applyBacktrackToVerifiedSafe(managed.data, 'L4A', reason);
      this.appendTranscript(managed, 'SYSTEM', `[L4A Backtrack] ${reason} UPI unlocked.`);
      this.emit(managed, 'BACKTRACK_CLEARED', managed.data);
    }

    this.emitSnapshot(managed);
    return managed.data;
  }

  /** Layer 4B: Offline Fallback Memory Challenge */
  private escalateToLayer4BMemoryChallenge(managed: ManagedSession): void {
    const nowIso = new Date().toISOString();
    if (managed.data.truthPing) {
      managed.data.truthPing.status = 'TIMED_OUT';
    }

    managed.data.layers.L4A = {
      ...managed.data.layers.L4A,
      status: 'TIMEOUT_FALLBACK',
      reasons: [
        `No reply from ${managed.relative.name}'s phone within ${this.l4aTimeoutMs / 1000}s (phone dead / offline).`,
        'Fail-safe automatically engaged Layer 4B Private Memory Challenge.',
      ],
      lastUpdated: nowIso,
    };

    const challenge = createMemoryChallenge(managed.relative);
    managed.data.memoryChallenge = challenge;
    managed.data.state = 'VERIFYING_L4B';

    managed.data.layers.L4B = {
      layer: 'L4B',
      name: 'Offline Memory Challenge Fallback',
      status: 'TRIGGERED',
      riskContribution: 20,
      latencyMs: 2,
      reasons: [`Active Family Vault Challenge issued: ${challenge.promptForParent}`],
      lastUpdated: nowIso,
    };

    managed.data.victimDirective = {
      ringColor: 'AMBER_CHECK',
      headline: 'Phone Unreachable - Ask 1 Quick Family Question',
      subtext: challenge.promptForParent,
      spokenGuidanceEnglish: `We could not reach ${managed.relative.name}'s phone. ${challenge.promptForParent}`,
      primaryButtons: [{ action: 'TAKE_OVER_DECOY', label: 'Caller Refused - Take Over Call' }],
    };

    this.appendTranscript(managed, 'SYSTEM', `[L4B Fallback Armed] ${challenge.promptForParent}`);
    this.emit(managed, 'MEMORY_CHALLENGE_PROMPT', challenge);
    this.emitSnapshot(managed);
  }

  /** Layer 4B Verification (via REST endpoint, Gemini tool call, or live caller transcript) */
  public submitMemoryAnswer(
    sessionId: string,
    callerResponseText: string,
    didCallerDodgeOrGetAngry = false
  ): PipelineSession | undefined {
    const managed = this.sessions.get(sessionId);
    if (!managed || !managed.data.memoryChallenge) return undefined;

    const result = verifyMemoryAnswer(
      managed.data.memoryChallenge,
      callerResponseText,
      didCallerDodgeOrGetAngry
    );

    if (result.passed) {
      applyBacktrackToVerifiedSafe(managed.data, 'L4B', result.reason);
      this.appendTranscript(managed, 'SYSTEM', `[L4B Backtrack] ${result.reason}`);
      this.emit(managed, 'BACKTRACK_CLEARED', managed.data);
    } else {
      managed.data.layers.L4B = {
        ...managed.data.layers.L4B,
        status: 'BLOCKED',
        riskContribution: 100,
        reasons: [result.reason],
        lastUpdated: new Date().toISOString(),
      };
      engageLayer5CircuitBreaker(
        managed.data,
        managed.relative,
        result.reason,
        this.l5CooldownSeconds
      );
      this.appendTranscript(managed, 'SYSTEM', `[L4B -> L5] ${result.reason} UPI locked!`);
      this.emit(managed, 'CIRCUIT_BREAKER_ENGAGED', managed.data);
    }

    this.emitSnapshot(managed);
    return managed.data;
  }

  /** Layer 5: 1-Tap AI Decoy Handover */
  public activateDecoyHandover(sessionId: string): PipelineSession | undefined {
    const managed = this.sessions.get(sessionId);
    if (!managed) return undefined;

    if (managed.l4aTimer) {
      clearTimeout(managed.l4aTimer);
      managed.l4aTimer = undefined;
    }

    if (!managed.data.upiLock.locked) {
      engageLayer5CircuitBreaker(
        managed.data,
        managed.relative,
        'Victim activated 1-Tap Panic Shield ("Take Over Call For Me").',
        this.l5CooldownSeconds
      );
    }

    managed.data.mode = 'DECOY_HANDOVER';
    managed.data.state = 'DECOY_ACTIVE';
    managed.data.victimDirective = {
      ringColor: 'PURPLE_DECOY',
      headline: 'You Are Safe - AnchorCall AI Took Over',
      subtext:
        'Your microphone is muted and your UPI is locked. Our AI decoy is stalling the scammer to collect evidence for the 1930 Cybercrime Helpline.',
      spokenGuidanceEnglish:
        'You are completely safe now. AnchorCall has taken over the call and locked your UPI.',
      primaryButtons: [{ action: 'HANG_UP_AND_REPORT', label: 'End Call & Download 1930 Dossier' }],
    };

    const summary = `Caller from ${managed.data.callMetadata.callerNumber} impersonating ${managed.relative.name}. Known UPI IDs so far: ${managed.data.extractedEntities.upiIds.join(', ') || 'none yet'}.`;
    managed.gemini.switchToDecoyMode(summary);

    const fallbackLine =
      'Wait dear, let me find my spectacles first... could you slowly repeat that UPI ID and the police station name one more time?';
    if (!managed.data.geminiConnected) {
      this.appendTranscript(managed, 'AI_DECOY', fallbackLine);
    } else {
      this.appendTranscript(managed, 'SYSTEM', '[L5 AI Decoy] Live Gemini 4 session switched to Decoy Persona.');
    }

    this.emitSnapshot(managed);
    return managed.data;
  }

  /** Layer 5: Guarded UPI Payment Attempt */
  public attemptUpiTransfer(sessionId: string, amountInr: number, recipientUpi: string) {
    const managed = this.sessions.get(sessionId);
    if (!managed) return undefined;

    extractEntitiesFromText(managed.data.extractedEntities, `${recipientUpi} ${amountInr}`);
    const verdict = checkUpiPaymentGuard(managed.data);
    this.appendTranscript(
      managed,
      'SYSTEM',
      verdict.allowed
        ? `[UPI Guard] Payment of INR ${amountInr} to ${recipientUpi} ALLOWED (Session Verified Safe).`
        : `[UPI Guard BLOCKED - HTTP 423] Stopped INR ${amountInr} transfer to ${recipientUpi}. ${verdict.message}`
    );
    this.emitSnapshot(managed);
    return { verdict, session: managed.data };
  }

  public get1930Report(sessionId: string) {
    const managed = this.sessions.get(sessionId);
    if (!managed) return undefined;
    return generate1930Dossier(managed.data, SYNTHETIC_FAMILY_VAULT.parentName, managed.relative);
  }

  /** Automated Synthetic Scenario Runner for Bulletproof Demos */
  public startSyntheticScenario(sessionId: string, scenarioId: ScenarioId): boolean {
    const managed = this.sessions.get(sessionId);
    const scenario = SYNTHETIC_SCENARIOS[scenarioId];
    if (!managed || !scenario) return false;

    for (const timer of managed.scenarioTimers) clearTimeout(timer);
    managed.scenarioTimers = [];

    for (const turn of scenario.scriptedTurns) {
      const t = setTimeout(() => {
        if (turn.triggerUpiOpen) {
          this.notifyUpiOpenedMidCall(sessionId);
        }
        this.ingestUtterance(sessionId, turn.speaker, turn.text, turn.simulatedTurnLagMs);
      }, turn.delayMs);
      managed.scenarioTimers.push(t);
    }

    return true;
  }

  private async handleGeminiToolCall(
    sessionId: string,
    name: string,
    args: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const managed = this.sessions.get(sessionId);
    if (!managed) return { ok: false, error: 'Session not found' };

    switch (name) {
      case 'report_layer_signal': {
        const layer = String(args.layer || 'L2').toUpperCase();
        const signalType = String(args.signalType || 'CRISIS');
        const evidenceQuote = String(args.evidenceQuote || '');
        if (layer === 'L2') {
          const res = applyGeminiLayer2Signal(managed.data, signalType, evidenceQuote);
          managed.data.layers.L2 = res.telemetry;
          if (res.shouldEscalateToL4 && managed.data.state === 'LISTENING') {
            await this.triggerLayer4ATruthPing(managed, evidenceQuote);
          }
        } else if (layer === 'L3') {
          managed.data.layers.L3 = evaluateLayer3Consistency(
            managed.data,
            managed.relative,
            evidenceQuote,
            undefined,
            { signalType, evidenceQuote }
          );
        }
        managed.data.riskScore = this.recalculateRiskScore(managed.data);
        this.emitSnapshot(managed);
        return { ok: true, riskScore: managed.data.riskScore };
      }

      case 'trigger_truth_ping': {
        await this.triggerLayer4ATruthPing(
          managed,
          String(args.demandSummary || 'Urgent money request from claimed relative.')
        );
        return { ok: true, state: managed.data.state };
      }

      case 'evaluate_memory_answer': {
        this.submitMemoryAnswer(
          sessionId,
          String(args.callerResponseText || ''),
          Boolean(args.didCallerDodgeOrGetAngry)
        );
        return { ok: true, state: managed.data.state };
      }

      case 'log_extracted_entity': {
        const type = String(args.entityType || '');
        const value = String(args.value || '').trim();
        const ent = managed.data.extractedEntities;
        if (value) {
          if (type === 'UPI_ID' && !ent.upiIds.includes(value)) ent.upiIds.push(value);
          if (type === 'PHONE_NUMBER' && !ent.phoneNumbers.includes(value)) ent.phoneNumbers.push(value);
          if (type === 'AMOUNT_INR' && !ent.amountsInr.includes(value)) ent.amountsInr.push(value);
          if (type === 'CLAIMED_LOCATION' && !ent.claimedLocations.includes(value)) ent.claimedLocations.push(value);
          if (type === 'CLAIMED_AUTHORITY' && !ent.claimedAuthorities.includes(value)) ent.claimedAuthorities.push(value);
          this.emitSnapshot(managed);
        }
        return { ok: true, extractedEntities: ent };
      }

      default:
        return { ok: false, error: `Unknown tool: ${name}` };
    }
  }

  private recalculateRiskScore(data: PipelineSession): number {
    if (data.state === 'VERIFIED_SAFE') return 5;
    if (data.state === 'SCAM_CONFIRMED' || data.state === 'DECOY_ACTIVE') return 98;
    const sum =
      data.layers.L1.riskContribution +
      data.layers.L2.riskContribution +
      data.layers.L3.riskContribution +
      data.layers.L4A.riskContribution +
      data.layers.L4B.riskContribution;
    return Math.min(95, sum);
  }

  private appendTranscript(
    managed: ManagedSession,
    speaker: TranscriptEntry['speaker'],
    text: string,
    latencyMs?: number
  ): void {
    const entry: TranscriptEntry = {
      id: `tr_${crypto.randomBytes(3).toString('hex')}`,
      timestamp: new Date().toISOString(),
      speaker,
      text,
      latencyMs,
    };
    managed.data.transcript.push(entry);
    this.emit(managed, 'TRANSCRIPT_APPEND', entry);
  }

  private emitSnapshot(managed: ManagedSession): void {
    void this.valkey.saveSession(managed.data.sessionId, managed.data).catch((error: unknown) => console.warn('[Valkey] Session persistence skipped:', error));
    if ((managed.data.state === 'SCAM_CONFIRMED' || managed.data.state === 'DECOY_ACTIVE') && managed.data.upiLock.locked) {
      void this.valkey.lockUpi(managed.data.sessionId, managed.data.upiLock.reason, this.l5CooldownSeconds).catch((error: unknown) => console.warn('[Valkey] UPI lock persistence skipped:', error));
    } else if (managed.data.state === 'VERIFIED_SAFE') {
      void this.valkey.unlockUpi(managed.data.sessionId).catch((error: unknown) => console.warn('[Valkey] UPI unlock persistence skipped:', error));
    }
    for (const [layer, telemetry] of Object.entries(managed.data.layers)) {
      void this.valkey.appendTelemetry(managed.data.sessionId, { layer, status: telemetry.status, reason: telemetry.reasons.join('; '), latencyMs: telemetry.latencyMs, timestamp: telemetry.lastUpdated }).catch(() => undefined);
    }
    this.emit(managed, 'SESSION_SNAPSHOT', managed.data);
  }

  private emit(managed: ManagedSession, type: WsServerEvent['type'], payload: unknown): void {
    const msg: WsServerEvent = {
      type,
      sessionId: managed.data.sessionId,
      timestamp: new Date().toISOString(),
      payload,
    };
    for (const client of managed.clients) {
      this.sendToSocket(client.ws, msg);
    }
    if (type === 'TRUTH_PING_DISPATCHED') {
      for (const client of this.guardianClients) this.sendToSocket(client, msg);
    }
    for (const listener of managed.eventListeners) listener(msg);
  }

  private sendToSocket(ws: WebSocket, event: WsServerEvent): void {
    if (ws.readyState === WebSocket.OPEN) {
      try { ws.send(JSON.stringify(event)); } catch { try { ws.terminate(); } catch { /* socket already closed */ } }
    }
  }
}

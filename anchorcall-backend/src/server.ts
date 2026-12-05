import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import { WebSocketServer } from 'ws';
import { z } from 'zod';
import { SYNTHETIC_FAMILY_VAULT, SYNTHETIC_SCENARIOS } from './data/familyVault';
import syntheticData from '../data/syntheticData.json';
import { PipelineOrchestrator } from './engine/pipelineOrchestrator';
import { GeminiLiveBridge } from './services/geminiLiveService';
import { ValkeyService } from './services/valkeyService';
import type { ScenarioId } from './types/pipeline';

const PORT = Number(process.env.PORT) || 4000;
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || '*';

const app = express();
app.use(cors({ origin: FRONTEND_ORIGIN === '*' ? true : FRONTEND_ORIGIN }));
app.use(express.json({ limit: '2mb' }));
function redactPrivateAnswers(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactPrivateAnswers);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !['expectedAnswers', 'expectedAnswer', 'acceptedVariants'].includes(key)).map(([key, child]) => [key, redactPrivateAnswers(child)]));
}
app.use((_req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => originalJson(redactPrivateAnswers(body))) as typeof res.json;
  next();
});
app.use('/demo-audio', express.static(path.resolve('public/demo-audio'), { setHeaders: (res) => { res.setHeader('X-AnchorMark-Provenance', 'known-synthetic-fixture'); } }));

// 0. Human-friendly landing page with live status for the tunnel / deployment URL
app.get('/', (_req, res) => {
  res.sendFile(path.resolve('public/index.html'));
});

const valkeyService = new ValkeyService();
const orchestrator = new PipelineOrchestrator(valkeyService);

// 1. Health & Configuration Check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'anchorcall-backend',
    timestamp: new Date().toISOString(),
    geminiConfigured: GeminiLiveBridge.isApiKeyPresent(),
    geminiPrimaryModel: process.env.GEMINI_LIVE_MODEL || 'gemini-4-live',
    valkeyConfigured: valkeyService.isConfigured(),
    valkeyConnected: valkeyService.isConnected(),
    availableScenarios: Object.keys(SYNTHETIC_SCENARIOS),
  });
});

// 2. Fetch Synthetic Family Vault & Scenarios (for frontend dropdowns)
app.get('/api/vault', (_req, res) => {
  res.json({
    vault: SYNTHETIC_FAMILY_VAULT,
    scenarios: Object.values(SYNTHETIC_SCENARIOS).map((s) => ({
      id: s.id,
      title: s.title,
      description: s.description,
      defaultFaults: s.defaultFaults,
    })),
  });
});

function publicScenario(item: (typeof syntheticData.scenarios)[number]) {
  return {
    id: item.id,
    title: item.title,
    expectedOutcome: item.expectedOutcome,
    audioFile: item.audioFile,
    storyBeats: 'storyBeats' in item ? item.storyBeats : undefined,
    callMetadata: {
      callerNumber: item.callMetadata.callerNumber,
      isSavedContact: item.callMetadata.isSavedContact,
      carrierFlag: item.callMetadata.carrierFlag,
      claimedRelative: item.callMetadata.claimedRelative,
      claimedRegion: 'claimedRegion' in item.callMetadata ? item.callMetadata.claimedRegion : undefined,
      claimedLanguage: 'claimedLanguage' in item.callMetadata ? item.callMetadata.claimedLanguage : undefined,
      demandedAmountInr: item.callMetadata.demandedAmountInr,
    },
  };
}

function publicVault(raw: string | undefined) {
  const relatives = raw ? JSON.parse(raw) as Array<Record<string, any>> : syntheticData.familyVault.trustedRelatives;
  return relatives.map((relative) => ({
    id: relative.id,
    name: relative.name,
    relation: relative.relation,
    currentKnownLocation: relative.currentKnownLocation,
    currentSchedule: relative.currentSchedule,
    homeRegion: relative.homeRegion,
    nativeLanguage: relative.nativeLanguage,
    comfortableLanguages: relative.comfortableLanguages,
    speechContextNote: relative.speechContextNote,
    offlineMemoryChallenges: (relative.offlineMemoryChallenges || []).map((challenge: Record<string, unknown>) => ({ id: challenge.id, question: challenge.question })),
  }));
}

// Synthetic family/scenario fixtures are seeded to Valkey on startup; JSON remains a safe fallback.
app.get('/api/scenarios', async (_req, res) => {
  try {
    const [scenarios, vault] = await Promise.all([valkeyService.getSyntheticScenarios(), valkeyService.getFamilyVault()]);
    const safeScenarios = (scenarios.length ? scenarios : syntheticData.scenarios) as typeof syntheticData.scenarios;
    res.json({ scenarios: safeScenarios.map(publicScenario), victim: vault.victim ? JSON.parse(vault.victim) : syntheticData.familyVault.victim, trustedRelatives: publicVault(vault.trustedRelatives), regionalSignalPolicy: syntheticData.regionalSignalPolicy });
  } catch {
    res.json({ scenarios: syntheticData.scenarios.map(publicScenario), victim: syntheticData.familyVault.victim, trustedRelatives: publicVault(undefined), regionalSignalPolicy: syntheticData.regionalSignalPolicy });
  }
});

app.get('/api/audio/provenance', (_req, res) => {
  try {
    const manifestPath = path.resolve('public/demo-audio/manifest.json');
    const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : { version: 1, marker: 'AnchorMark', assets: [] };
    res.json(manifest);
  } catch {
    res.json({ version: 1, marker: 'AnchorMark', assets: [] });
  }
});

app.post('/api/demo/scenarios/:scenarioId/start', async (req, res) => {
  const scenario = syntheticData.scenarios.find((item) => item.id === req.params.scenarioId);
  if (!scenario) { res.status(404).json({ error: 'Synthetic scenario not found' }); return; }
  const metadata = scenario.callMetadata;
  const session = await orchestrator.createSession({
    connectGemini: req.body?.connectGemini !== false,
    callMetadata: {
      callerNumber: metadata.callerNumber,
      claimedRelativeId: 'rohan',
      isVoip: metadata.carrierFlag === 'VOIP_UNVERIFIED',
      isKnownContactNumber: metadata.isSavedContact,
      callHourLocal: new Date().getHours(),
      upiAppOpenedMidCall: metadata.upiAppOpenedMidCall,
    },
    faults: {
      bypassL1HackedSim: scenario.faultInjection.bypassL1_spoofedSim,
      bypassL3FlawlessDeepfake: scenario.faultInjection.bypassL3_flawlessClone,
      l4aRelativeOffline: scenario.faultInjection.l4a_guardianOffline,
    },
  });
  const audioPath = path.resolve('public/demo-audio', scenario.audioFile);
  const audioAvailable = fs.existsSync(audioPath);
  const streamAudio = req.body?.streamAudio === true && audioAvailable;
  let fixtureSha256: string | undefined;
  if (streamAudio) {
    try {
      const manifest = JSON.parse(fs.readFileSync(path.resolve('public/demo-audio/manifest.json'), 'utf8'));
      fixtureSha256 = manifest.assets?.find((asset: { file: string; sha256: string }) => asset.file === scenario.audioFile)?.sha256;
    } catch { fixtureSha256 = undefined; }
    orchestrator.markSyntheticAudio(session.sessionId, fixtureSha256);
  }
  // When no browser audio stream is available, use the scenario transcript through the same layer pipeline.
  if (!streamAudio) orchestrator.ingestUtterance(session.sessionId, 'CALLER', scenario.script, 0);
  if (metadata.upiAppOpenedMidCall) orchestrator.notifyUpiOpenedMidCall(session.sessionId);
  res.status(201).json({ session: orchestrator.getSession(session.sessionId), scenario: publicScenario(scenario), transcriptFallback: !streamAudio, audioUrl: audioAvailable ? `/demo-audio/${scenario.audioFile}` : null });
});

// 3. Create a New Live Call Protection Session
app.post('/api/sessions', async (req, res) => {
  const schema = z.object({
    scenarioId: z
      .enum(['SCENARIO_A_VOICE_CLONE', 'SCENARIO_B_HARD_MODE', 'SCENARIO_C_GENUINE_EMERGENCY'])
      .optional(),
    connectGemini: z.boolean().optional(),
    callMetadata: z
      .object({
        callerNumber: z.string().optional(),
        claimedRelativeId: z.string().optional(),
        isVoip: z.boolean().optional(),
        isKnownContactNumber: z.boolean().optional(),
        callHourLocal: z.number().optional(),
      })
      .optional(),
    faults: z
      .object({
        bypassL1HackedSim: z.boolean().optional(),
        bypassL3FlawlessDeepfake: z.boolean().optional(),
        l4aRelativeOffline: z.boolean().optional(),
      })
      .optional(),
  });

  const parsed = schema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const session = await orchestrator.createSession(parsed.data);
  res.status(201).json(session);
});

// 4. Get Live Session Snapshot
app.get('/api/sessions/:id', (req, res) => {
  const session = orchestrator.getSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  res.json(session);
});

// 5. Start Automated Synthetic Call Scenario
app.post('/api/sessions/:id/simulate/:scenarioId', (req, res) => {
  const ok = orchestrator.startSyntheticScenario(
    req.params.id,
    req.params.scenarioId as ScenarioId
  );
  if (!ok) {
    res.status(404).json({ error: 'Session or Scenario not found' });
    return;
  }
  res.json({ ok: true, started: req.params.scenarioId });
});

// 6. Inject a Manual Utterance (Text or STT from Frontend)
app.post('/api/sessions/:id/utterance', (req, res) => {
  const schema = z.object({
    speaker: z.enum(['CALLER', 'VICTIM']),
    text: z.string().min(1),
    simulatedTurnLagMs: z.number().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const session = orchestrator.ingestUtterance(
    req.params.id,
    parsed.data.speaker,
    parsed.data.text,
    parsed.data.simulatedTurnLagMs
  );
  if (!session) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  res.json(session);
});

// 7. Toggle Live Fault Injection (L1 Hacked SIM, L3 Flawless Deepfake, L4A Offline)
app.patch('/api/sessions/:id/faults', (req, res) => {
  const session = orchestrator.updateFaults(req.params.id, req.body ?? {});
  if (!session) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  res.json(session);
});

// 8. Notify L1 That Victim Opened UPI App Mid-Call
app.post('/api/sessions/:id/events/upi-opened', (req, res) => {
  const session = orchestrator.notifyUpiOpenedMidCall(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  res.json(session);
});

// 9. L4A Guardian Reply Endpoint (Direct HTTP alternative/mirror to Valkey Pub/Sub)
app.post('/api/sessions/:id/guardian-reply', (req, res) => {
  const schema = z.object({
    pingId: z.string().optional(),
    decision: z.enum(['I_AM_SAFE_SCAM', 'IT_IS_REALLY_ME']),
    guardianNote: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const session = orchestrator.handleGuardianReply({
    sessionId: req.params.id,
    pingId: parsed.data.pingId ?? 'manual_http',
    decision: parsed.data.decision,
    guardianNote: parsed.data.guardianNote,
  });
  if (!session) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  res.json(session);
});

// 10. L4B Submit Memory Challenge Answer
app.post('/api/sessions/:id/memory-answer', (req, res) => {
  const schema = z.object({
    callerResponseText: z.string().min(1),
    didCallerDodgeOrGetAngry: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const session = orchestrator.submitMemoryAnswer(
    req.params.id,
    parsed.data.callerResponseText,
    parsed.data.didCallerDodgeOrGetAngry
  );
  if (!session) {
    res.status(404).json({ error: 'Session or active Memory Challenge not found' });
    return;
  }
  res.json(session);
});

// 11. L5 Activate 1-Tap AI Decoy Handover
app.post('/api/sessions/:id/decoy/activate', (req, res) => {
  const session = orchestrator.activateDecoyHandover(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  res.json(session);
});

// 12. L5 Attempt UPI Payment (Returns HTTP 423 Locked when scam/verification active!)
app.post('/api/sessions/:id/upi/attempt', (req, res) => {
  const schema = z.object({
    amountInr: z.number().positive(),
    recipientUpi: z.string().min(3),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const result = orchestrator.attemptUpiTransfer(
    req.params.id,
    parsed.data.amountInr,
    parsed.data.recipientUpi
  );
  if (!result) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  res.status(result.verdict.httpStatus).json(result.verdict);
});

// 13. L5 Download 1930 / NCRP / Chakshu Cybercrime Dossier
app.get('/api/sessions/:id/report', (req, res) => {
  const report = orchestrator.get1930Report(req.params.id);
  if (!report) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  void valkeyService.saveDossier(req.params.id, report).catch(() => undefined);
  res.json(report);
});


function buildUiCards(session: any) {
  const cards: Array<{ component: string; version: number; props: Record<string, unknown> }> = [
    { component: 'summary', version: 1, props: { cardId: 'risk-summary', title: session.victimDirective?.headline || 'AnchorCall Shield', body: session.victimDirective?.subtext || `Risk score ${session.riskScore}/100`, status: session.state } },
    { component: 'status', version: 1, props: { cardId: 'risk-status', title: `Risk ${session.riskScore}/100`, body: `Protection state: ${session.state}` } },
    { component: 'list', version: 1, props: { cardId: 'pipeline-layers', title: 'Five-layer pipeline', items: Object.entries(session.layers || {}).map(([id, layer]: [string, any]) => `${id}: ${layer.name} - ${layer.status}`) } },
    { component: 'detail', version: 1, props: { cardId: 'call-context', title: 'Call context', body: `${session.callMetadata?.callerNumber || 'Unknown caller'} - claimed relative: ${session.callMetadata?.claimedRelativeId || 'unknown'}` } },
    { component: 'notice', version: 1, props: { cardId: 'safety-notice', title: 'Safety reminder', body: 'Pause transfers until a family member confirms through a separate channel.' } },
  ];
  if (session.truthPing) cards.push({ component: 'confirm', version: 1, props: { cardId: 'truth-ping', title: 'Family Truth-Ping', body: `Check with ${session.truthPing.targetRelativeName || 'your family member'} on their own phone.` } });
  if (session.memoryChallenge?.promptForParent) cards.push({ component: 'choices', version: 1, props: { cardId: 'memory-challenge', title: 'Private memory check', body: session.memoryChallenge.promptForParent } });
  if (session.state === 'SCAM_CONFIRMED' || session.state === 'DECOY_ACTIVE') cards.push({ component: 'result', version: 1, props: { cardId: 'scam-result', title: 'Payment paused', body: 'The pipeline identified a high-risk call. Review the incident report before taking action.' } });
  return cards;
}

app.get('/api/sessions/:id/ui', (req, res) => {
  const session = orchestrator.getSession(req.params.id);
  if (!session) { res.status(404).json({ error: 'Session not found' }); return; }
  res.json({ cards: buildUiCards(session) });
});

app.get('/api/sessions/:id/events', (req, res) => {
  const sessionId = req.params.id;
  const session = orchestrator.getSession(sessionId);
  if (!session) { res.status(404).end(); return; }
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  const send = (current: typeof session) => res.write(`data: ${JSON.stringify({ session: redactPrivateAnswers(current), cards: buildUiCards(current) })}\n\n`);
  send(session);
  const unsubscribe = orchestrator.registerEventListener(sessionId, () => {
    const current = orchestrator.getSession(sessionId);
    if (current) send(current);
  });
  const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), 15000);
  req.on('close', () => { clearInterval(heartbeat); unsubscribe?.(); });
});

// Attach WebSocket Server on the same HTTP server
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws, req) => {
  const url = new URL(req.url || '/', `http://0.0.0.0:${PORT}`);
  const sessionId = url.searchParams.get('sessionId') || '';
  const role = url.searchParams.get('role') === 'guardian' ? 'guardian' : 'parent';

  if (!orchestrator.registerWsClient(sessionId, ws, role)) {
    ws.send(JSON.stringify({ type: 'ERROR', payload: 'Invalid sessionId' }));
    ws.close();
    return;
  }

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString()) as {
        type: string;
        data?: string;
        speaker?: 'CALLER' | 'VICTIM';
        text?: string;
        decision?: 'I_AM_SAFE_SCAM' | 'IT_IS_REALLY_ME';
        pingId?: string;
      };

      if (msg.type === 'AUDIO_PCM_16K' && msg.data) {
        orchestrator.streamPcmAudio(sessionId, msg.data);
      } else if (msg.type === 'AUDIO_END') {
        orchestrator.endPcmAudioStream(sessionId);
      } else if (msg.type === 'TEXT_UTTERANCE' && msg.text) {
        orchestrator.ingestUtterance(sessionId, msg.speaker || 'CALLER', msg.text);
      } else if (msg.type === 'GUARDIAN_REPLY' && msg.decision) {
        orchestrator.handleGuardianReply({
          sessionId,
          pingId: msg.pingId || 'ws_reply',
          decision: msg.decision,
        });
      }
    } catch {
      ws.send(JSON.stringify({ type: 'ERROR', payload: 'Malformed JSON frame' }));
    }
  });
});

async function boot() {
  await valkeyService.connect((payload) => {
    orchestrator.handleGuardianReply(payload);
  }, (sessionId) => orchestrator.handleUpiLockExpired(sessionId));

  server.listen(PORT, process.env.HOST || "0.0.0.0", () => {
    console.log(`AnchorCall 5-Layer Backend listening on http://0.0.0.0:${PORT}`);
    console.log(`WebSocket endpoint ready at ws://localhost:${PORT}/ws?sessionId=<ID>&role=parent|guardian`);
  });
}

void boot();

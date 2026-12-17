import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import cors from 'cors';
import WebSocket, { WebSocketServer } from 'ws';
import { z } from 'zod';
import { SYNTHETIC_FAMILY_VAULT, SYNTHETIC_SCENARIOS } from './data/familyVault';
import syntheticData from '../data/syntheticData.json';
import { PipelineOrchestrator } from './engine/pipelineOrchestrator';
import { GeminiLiveBridge } from './services/geminiLiveService';
import { ValkeyService } from './services/valkeyService';
import type { ScenarioId } from './types/pipeline';

const PORT = Number(process.env.PORT) || 4000;
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || '*';
const backendRootPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const frontendDistPath = path.resolve(backendRootPath, '../anchorcall-app/dist');

const app = express();
const asyncRoute = (handler: RequestHandler): RequestHandler => (req, res, next) => {
  void Promise.resolve(handler(req, res, next)).catch(next);
};
function sendWs(ws: WebSocket, message: unknown): boolean {
  if (ws.readyState !== WebSocket.OPEN) return false;
  try { ws.send(JSON.stringify(message)); return true; }
  catch (error) { console.warn('[WebSocket] Send dropped after socket changed state:', error); return false; }
}
app.set('trust proxy', 1);
app.use(cors({
  origin: FRONTEND_ORIGIN === '*' ? true : FRONTEND_ORIGIN,
  allowedHeaders: ['Content-Type', 'ngrok-skip-browser-warning'],
  exposedHeaders: ['Content-Type', 'X-AnchorMark-Provenance'],
}));
app.use(express.json({ limit: '2mb' }));
function redactPrivateAnswers(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactPrivateAnswers);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !['expectedAnswers', 'expectedAnswer', 'acceptedVariants'].includes(key)).map(([key, child]) => [key, redactPrivateAnswers(child)]));
}
app.use((_req, res, next) => {
  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (res.statusCode >= 400) {
      const details = body && typeof body === 'object' ? body as Record<string, unknown> : {};
      const message = res.statusCode === 423
        ? 'Payment paused for your safety.'
        : res.statusCode >= 500
          ? 'The service is temporarily unavailable. Please try again.'
          : res.statusCode === 400
            ? 'Please check the information and try again.'
            : 'The requested action could not be completed.';
      const code = typeof details.code === 'string' ? details.code : res.statusCode === 423 ? 'UPI_COOLDOWN' : res.statusCode === 404 ? 'NOT_FOUND' : res.statusCode === 400 ? 'INVALID_REQUEST' : 'REQUEST_FAILED';
      return originalJson({ ok: false, code, message, ...(Number.isFinite(details.remainingSeconds) ? { remainingSeconds: Number(details.remainingSeconds) } : {}) });
    }
    return originalJson(redactPrivateAnswers(body));
  }) as typeof res.json;
  next();
});
app.use('/demo-audio', express.static(path.resolve(backendRootPath, 'public/demo-audio'), { setHeaders: (res) => { res.setHeader('X-AnchorMark-Provenance', 'known-synthetic-fixture'); } }));

const valkeyService = new ValkeyService();
const orchestrator = new PipelineOrchestrator(valkeyService);
let activeMurfStreams = 0;

// 1. Health & Configuration Check
app.get('/api/health', asyncRoute(async (_req, res) => {
  const valkey = await valkeyService.pingStatus();
  res.json({
    ok: true,
    service: 'anchorcall-backend',
    timestamp: new Date().toISOString(),
    geminiConfigured: GeminiLiveBridge.isApiKeyPresent(),
    geminiPrimaryModel: process.env.GEMINI_LIVE_MODEL || 'gemini-4-live',
    valkeyConfigured: valkeyService.isConfigured(),
    valkeyConnected: valkey.connected,
    valkeyPingMs: valkey.latencyMs,
    murfConfigured: Boolean(process.env.MURF_API_KEY?.trim()),
    availableScenarios: Object.keys(SYNTHETIC_SCENARIOS),
  });
}));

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
app.get('/api/scenarios', asyncRoute(async (_req, res) => {
  try {
    const [scenarios, vault] = await Promise.all([valkeyService.getSyntheticScenarios(), valkeyService.getFamilyVault()]);
    const safeScenarios = (scenarios.length ? scenarios : syntheticData.scenarios) as typeof syntheticData.scenarios;
    res.json({ scenarios: safeScenarios.map(publicScenario), victim: vault.victim ? JSON.parse(vault.victim) : syntheticData.familyVault.victim, trustedRelatives: publicVault(vault.trustedRelatives), regionalSignalPolicy: syntheticData.regionalSignalPolicy });
  } catch {
    res.json({ scenarios: syntheticData.scenarios.map(publicScenario), victim: syntheticData.familyVault.victim, trustedRelatives: publicVault(undefined), regionalSignalPolicy: syntheticData.regionalSignalPolicy });
  }
}));

app.get('/api/audio/provenance', (_req, res) => {
  try {
    const manifestPath = path.resolve(backendRootPath, 'public/demo-audio/manifest.json');
    const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : { version: 1, marker: 'AnchorMark', assets: [] };
    res.json(manifest);
  } catch {
    res.json({ version: 1, marker: 'AnchorMark', assets: [] });
  }
});

app.post('/api/voice/grounding', asyncRoute(async (req, res) => {
  const parsed = z.object({ kind: z.enum(['memory_check', 'scam_stopped']) }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Choose a valid voice message.' }); return; }
  const apiKey = process.env.MURF_API_KEY?.trim();
  if (!apiKey) { res.status(503).json({ error: 'Voice guidance is unavailable.' }); return; }
  if (activeMurfStreams >= 2) { res.status(429).json({ error: 'Voice guidance is busy. Try again shortly.' }); return; }

  activeMurfStreams += 1;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });
  const message = parsed.data.kind === 'memory_check'
      ? 'Take your time. Ask the caller one private family question. You do not need to rush or send money.'
    : `Stop and take a breath. Your family member confirmed they are safe. This caller is pretending to be them. Your money is protected. You can safely hang up.`;
  try {
    const response = await fetch(process.env.MURF_STREAM_URL || 'https://in.api.murf.ai/v1/speech/stream', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', 'api-key': apiKey },
      body: JSON.stringify({ text: message, voiceId: process.env.MURF_GROUNDING_VOICE_ID || process.env.MURF_SCAMMER_VOICE_ID || 'Abhinav', model: 'falcon-2.1', locale: 'en-IN', format: 'MP3', channelType: 'MONO', sampleRate: 24000 }),
    });
    if (!response.ok) {
      console.warn(`[Murf] Grounding voice request returned HTTP ${response.status}.`);
      res.status(502).json({ error: 'Voice guidance is temporarily unavailable.' });
      return;
    }
    const audio = Buffer.from(await response.arrayBuffer());
    if (!audio.length) { res.status(502).json({ error: 'Voice guidance returned no audio.' }); return; }
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'no-store');
    res.send(audio);
  } catch (error) {
    if (!res.headersSent) res.status(502).json({ error: 'Voice guidance is temporarily unavailable.' });
    if (!(error instanceof Error && error.name === 'AbortError')) console.warn('[Murf] Grounding voice request failed.');
  } finally {
    clearTimeout(timeout);
    activeMurfStreams = Math.max(0, activeMurfStreams - 1);
  }
}));

app.post('/api/demo/scenarios/:scenarioId/start', asyncRoute(async (req, res) => {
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
  const audioPath = path.resolve(backendRootPath, 'public/demo-audio', scenario.audioFile);
  const audioAvailable = fs.existsSync(audioPath);
  const streamAudio = req.body?.streamAudio === true && audioAvailable;
  let fixtureSha256: string | undefined;
  if (streamAudio) {
    try {
      const manifest = JSON.parse(fs.readFileSync(path.resolve(backendRootPath, 'public/demo-audio/manifest.json'), 'utf8'));
      fixtureSha256 = manifest.assets?.find((asset: { file: string; sha256: string }) => asset.file === scenario.audioFile)?.sha256;
    } catch { fixtureSha256 = undefined; }
    orchestrator.markSyntheticAudio(session.sessionId, fixtureSha256);
  }
  // When no browser audio stream is available, use the scenario transcript through the same layer pipeline.
  if (!streamAudio) orchestrator.ingestUtterance(session.sessionId, 'CALLER', scenario.script, 0);
  if (metadata.upiAppOpenedMidCall) orchestrator.notifyUpiOpenedMidCall(session.sessionId);
  res.status(201).json({ session: orchestrator.getSession(session.sessionId), scenario: publicScenario(scenario), transcriptFallback: !streamAudio, audioUrl: audioAvailable ? `/demo-audio/${scenario.audioFile}` : null });
}));

// 3. Create a New Live Call Protection Session
app.post('/api/sessions', asyncRoute(async (req, res) => {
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
}));

// 4. Get Live Session Snapshot
app.get('/api/sessions/:id', (req, res) => {
  const session = orchestrator.getSession(req.params.id);
  if (!session) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  res.json(session);
});

app.post(['/api/sessions/:id/reset', '/api/session/:id/reset'], asyncRoute(async (req, res) => {
  const sessionId = String(req.params.id);
  const ok = orchestrator.resetSession(sessionId);
  if (!ok) { res.status(404).json({ error: 'Session not found.' }); return; }
  try { await valkeyService.deleteSessionData(sessionId); } catch { /* session is already reset in memory */ }
  res.json({ ok: true });
}));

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
app.post(['/api/sessions/:id/memory-answer', '/api/session/:id/memory-answer'], (req, res) => {
  const sessionId = String(req.params.id);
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
    sessionId,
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
app.post(['/api/sessions/:id/upi/attempt', '/api/session/:id/upi-attempt'], asyncRoute(async (req, res) => {
  const sessionId = String(req.params.id);
  const schema = z.object({
    amountInr: z.number().positive(),
    recipientUpi: z.string().min(3),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }
  const lockStatus = await valkeyService.getUpiLockStatus(sessionId).catch(() => ({ locked: false, remainingSeconds: 0 }));
  const sessionBeforeAttempt = orchestrator.getSession(sessionId);
  if (!lockStatus.locked && sessionBeforeAttempt?.upiLock.locked && sessionBeforeAttempt.upiLock.unlocksAt && Date.parse(sessionBeforeAttempt.upiLock.unlocksAt) <= Date.now()) {
    orchestrator.handleUpiLockExpired(sessionId);
  }
  const result = orchestrator.attemptUpiTransfer(
    sessionId,
    parsed.data.amountInr,
    parsed.data.recipientUpi
  );
  if (!result) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  res.status(result.verdict.httpStatus).json(result.verdict);
}));

// 13. L5 Download 1930 / NCRP / Chakshu Cybercrime Dossier
app.get(['/api/sessions/:id/report', '/api/session/:id/dossier'], (req, res) => {
  const sessionId = String(req.params.id);
  const report = orchestrator.get1930Report(sessionId);
  if (!report) {
    res.status(404).json({ error: 'Session not found' });
    return;
  }
  void valkeyService.saveDossier(sessionId, report).catch(() => undefined);
  res.json(report);
});


function buildUiCards(session: any) {
  const stateCopy: Record<string, { title: string; body: string }> = {
    LISTENING: { title: 'Call in progress', body: 'AnchorCall is listening for an urgent request.' },
    CAUTION: { title: 'Taking a closer look', body: 'Pause and check the request with someone you trust.' },
    VERIFYING_L4A: { title: 'Checking with family', body: 'A family member has been asked to confirm what is happening.' },
    VERIFYING_L4B: { title: 'Quick family check', body: 'Ask the caller the private question shown here.' },
    SCAM_CONFIRMED: { title: 'Request paused', body: 'The family check could not confirm this request. Do not send money yet.' },
    DECOY_ACTIVE: { title: 'Request paused', body: 'Stay calm and keep money where it is while your family checks.' },
    VERIFIED_SAFE: { title: 'Family check complete', body: 'Your family confirmed this call. Continue carefully.' },
  };
  const currentCopy = stateCopy[session.state] || { title: 'Call safety check', body: 'Pause urgent requests and check through a number you already trust.' };
  const cards: Array<{ component: string; version: number; props: Record<string, unknown> }> = [
    { component: 'summary', version: 1, props: { cardId: 'family-status', title: currentCopy.title, body: currentCopy.body } },
  ];
  if (session.truthPing?.status === 'PENDING' && session.state !== 'SCAM_CONFIRMED' && session.state !== 'DECOY_ACTIVE') {
    cards.push({ component: 'confirm', version: 1, props: { cardId: 'family-confirmation', title: 'Family check sent', body: 'Wait for your family member to confirm through their own phone.' } });
  }
  if (session.memoryChallenge?.promptForParent && session.state === 'VERIFYING_L4B') {
    cards.push({ component: 'choices', version: 1, props: { cardId: 'private-question', title: 'Ask a private question', body: session.memoryChallenge.promptForParent } });
  }
  if (session.state === 'SCAM_CONFIRMED' || session.state === 'DECOY_ACTIVE') {
    cards.push({ component: 'result', version: 1, props: { cardId: 'safety-result', title: 'Do not send money yet', body: 'Contact your family using a number you already trust.' } });
  }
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
  if (!session) { res.status(404).json({ error: 'Session not found.' }); return; }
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

// The Expo single-file web export is served from this backend origin in demo/deployment mode.
app.use(express.static(frontendDistPath, { index: false, fallthrough: true }));
app.use((req, res, next) => {
  if (req.path === '/api' || req.path.startsWith('/api/') || req.path.startsWith('/ws/') || req.path === '/demo-audio' || req.path.startsWith('/demo-audio/')) {
    res.status(404).json({ error: 'Route not found.' });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.status(404).type('text/plain').send('Not found.'); return; }
  const indexPath = path.join(frontendDistPath, 'index.html');
  if (!fs.existsSync(indexPath)) {
    if (req.path.startsWith('/api/')) res.status(503).json({ ok: false, code: 'WEB_BUNDLE_MISSING', message: 'The web app is not built yet.' });
    else res.status(503).type('text/plain').send('The web app is not built yet. Run npm run build:all from anchorcall-backend.');
    return;
  }
  res.sendFile(indexPath, (error) => { if (error) next(error); });
});

app.use((error: unknown, req: Request, res: Response, next: NextFunction) => {
  const diagnostic = error instanceof Error
    ? { name: error.name, message: error.message, stack: error.stack }
    : { valueType: typeof error };
  console.error('[HTTP] Request failed', { method: req.method, path: req.path, error: diagnostic });
  if (res.headersSent) { next(error); return; }
  const malformedJson = Boolean(error && typeof error === 'object' && 'type' in error && (error as { type?: string }).type === 'entity.parse.failed');
  const statusHint = error && typeof error === 'object' ? (error as { status?: unknown }).status : undefined;
  const status = malformedJson ? 400 : typeof statusHint === 'number' && Number.isInteger(statusHint) && statusHint >= 400 && statusHint <= 599 ? statusHint : 500;
  res.status(status).json({
    ok: false,
    code: malformedJson ? 'INVALID_JSON' : status === 413 ? 'PAYLOAD_TOO_LARGE' : status < 500 ? 'REQUEST_FAILED' : 'INTERNAL_ERROR',
    message: status === 413 ? 'The request is too large.' : status < 500 ? 'Please check the request and try again.' : 'The service is temporarily unavailable. Please try again.',
  });
});

// Upgrade WebSocket requests before Express routes; support the current app and the
// explicit parent/guardian channel contract used by the public demo.
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  const pathname = new URL(req.url || '/', 'http://localhost').pathname;
  if (pathname !== '/ws/parent' && pathname !== '/ws/guardian' && pathname !== '/ws') {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (ws, req) => {
  const url = new URL(req.url || '/', 'http://localhost');
  const sessionId = url.searchParams.get('sessionId') || '';
  const pathname = url.pathname;
  const role: 'guardian' | 'parent' = pathname === '/ws/guardian' || (pathname === '/ws' && url.searchParams.get('role') === 'guardian') ? 'guardian' : 'parent';

  if (pathname === '/ws/guardian') {
    orchestrator.registerGuardianWsClient(ws);
  } else if (!orchestrator.registerWsClient(sessionId, ws, role)) {
    sendWs(ws, { type: 'ERROR', payload: 'Invalid sessionId' });
    ws.close(1008, 'Session unavailable');
    return;
  }

  const heartbeatSocket = ws as typeof ws & { isAlive?: boolean };
  heartbeatSocket.isAlive = true;
  ws.on('pong', () => { heartbeatSocket.isAlive = true; });
  ws.on('error', (error) => console.warn('[WebSocket] Client socket error:', error.message));

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString()) as {
        type: string;
        data?: string;
        speaker?: 'CALLER' | 'VICTIM';
        text?: string;
        decision?: 'I_AM_SAFE' | 'I_AM_SAFE_SCAM' | 'ITS_REALLY_ME' | 'IT_IS_REALLY_ME';
        sessionId?: string;
        pingId?: string;
      };

      if (role === 'parent' && msg.type === 'AUDIO_PCM_16K' && msg.data) {
        orchestrator.streamPcmAudio(sessionId, msg.data);
      } else if (role === 'parent' && msg.type === 'AUDIO_END') {
        orchestrator.endPcmAudioStream(sessionId);
      } else if (role === 'parent' && msg.type === 'TEXT_UTTERANCE' && msg.text) {
        orchestrator.ingestUtterance(sessionId, msg.speaker || 'CALLER', msg.text);
      } else if (role === 'guardian' && msg.type === 'GUARDIAN_REPLY' && msg.decision) {
        const decision = msg.decision === 'I_AM_SAFE' ? 'I_AM_SAFE_SCAM' : msg.decision === 'ITS_REALLY_ME' ? 'IT_IS_REALLY_ME' : msg.decision;
        const accepted = orchestrator.handleGuardianReply({
          sessionId: msg.sessionId || sessionId,
          pingId: msg.pingId || '',
          decision,
        });
        if (accepted) sendWs(ws, { type: 'GUARDIAN_REPLY_ACCEPTED', sessionId: msg.sessionId || sessionId, pingId: msg.pingId });
      }
    } catch {
      sendWs(ws, { type: 'ERROR', payload: 'Malformed message.' });
    }
  });
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    const client = ws as typeof ws & { isAlive?: boolean };
    if (!client.isAlive) { ws.terminate(); continue; }
    client.isAlive = false;
    try { ws.ping(); } catch { ws.terminate(); }
  }
}, 20000);
server.on('close', () => clearInterval(heartbeat));
process.on('unhandledRejection', (reason) => console.error('[Runtime] Unhandled async error:', reason));
process.on('uncaughtException', (error) => console.error('[Runtime] Uncaught exception; process retained for demo diagnostics:', error));

async function boot() {
  await valkeyService.connect((payload) => {
    orchestrator.handleGuardianReply(payload);
  }, (sessionId) => orchestrator.handleUpiLockExpired(sessionId));

  server.listen(PORT, process.env.HOST || "0.0.0.0", () => {
    console.log(`AnchorCall 5-Layer Backend listening on http://0.0.0.0:${PORT}`);
    console.log(`Parent audio WebSocket: /ws/parent?sessionId=<ID>; guardian alerts: /ws/guardian`);
    if (!fs.existsSync(path.join(frontendDistPath, 'index.html'))) console.warn(`[Web] Frontend bundle missing at ${frontendDistPath}; run npm run build:all.`);
  });
}

void boot();

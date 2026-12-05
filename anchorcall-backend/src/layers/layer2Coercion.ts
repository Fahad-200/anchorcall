import type { LayerTelemetry, PipelineSession } from '../types/pipeline';

const PATTERNS = {
  crisis: /\b(accident|crashed|crash|police|arrest|detained|custody|hospital|kidnap|fir|jail|trouble|injured)\b/i,
  urgency: /\b(right now|immediately|urgent|urgently|2 minutes|3 minutes|5 minutes|hurry|quick|quickly|before they|no time)\b/i,
  secrecy: /\b(don't tell|do not tell|keep it secret|nobody else|anyone else|don't hang up|do not hang up|stay on the line|between us)\b/i,
  moneyPull: /\b(upi|rupees|rs\.?|₹|transfer|send money|paytm|gpay|phonepe|account|send \d+|@ok|@ybl|@ibl|@axl)\b/i,
  victimPanic: /\b(shaking|scared|oh god|crying|panicking|please don't hurt|let me open my upi|i'm terrified)\b/i,
};

export interface L2EvaluationResult {
  telemetry: LayerTelemetry;
  shouldEscalateToL4: boolean;
  newlyDetectedMarkers: string[];
}

export function evaluateLayer2Transcript(
  session: PipelineSession,
  speaker: 'CALLER' | 'VICTIM',
  text: string
): L2EvaluationResult {
  const start = performance.now();
  const newlyDetectedMarkers: string[] = [];

  if (speaker === 'CALLER') {
    if (PATTERNS.crisis.test(text) && !session.coercionFlags.crisis) {
      session.coercionFlags.crisis = true;
      newlyDetectedMarkers.push('CRISIS_HOOK');
    }
    if (PATTERNS.urgency.test(text) && !session.coercionFlags.urgency) {
      session.coercionFlags.urgency = true;
      newlyDetectedMarkers.push('ARTIFICIAL_URGENCY');
    }
    if (PATTERNS.secrecy.test(text) && !session.coercionFlags.secrecy) {
      session.coercionFlags.secrecy = true;
      newlyDetectedMarkers.push('SECRECY_ISOLATION');
    }
    if (PATTERNS.moneyPull.test(text) && !session.coercionFlags.moneyPull) {
      session.coercionFlags.moneyPull = true;
      newlyDetectedMarkers.push('URGENT_MONEY_PULL');
    }
  }

  if (speaker === 'VICTIM' && PATTERNS.victimPanic.test(text) && !session.coercionFlags.victimPanic) {
    session.coercionFlags.victimPanic = true;
    newlyDetectedMarkers.push('VICTIM_DISTRESS_SPIKE');
  }

  return computeLayer2Telemetry(session, performance.now() - start, newlyDetectedMarkers);
}

export function applyGeminiLayer2Signal(
  session: PipelineSession,
  signalType: string,
  evidenceQuote: string
): L2EvaluationResult {
  const start = performance.now();
  const normalized = signalType.toUpperCase();
  const newlyDetectedMarkers: string[] = [];

  if (normalized.includes('CRISIS')) session.coercionFlags.crisis = true;
  if (normalized.includes('URGENCY')) session.coercionFlags.urgency = true;
  if (normalized.includes('SECRECY')) session.coercionFlags.secrecy = true;
  if (normalized.includes('MONEY')) session.coercionFlags.moneyPull = true;
  if (normalized.includes('PANIC')) session.coercionFlags.victimPanic = true;

  newlyDetectedMarkers.push(`GEMINI_LIVE:${normalized} ("${evidenceQuote}")`);
  return computeLayer2Telemetry(session, performance.now() - start, newlyDetectedMarkers);
}

function computeLayer2Telemetry(
  session: PipelineSession,
  elapsedMs: number,
  newlyDetectedMarkers: string[]
): L2EvaluationResult {
  const f = session.coercionFlags;
  const reasons: string[] = [];
  let risk = 0;

  if (f.crisis) {
    risk += 15;
    reasons.push('Crisis Hook detected (accident / police / medical distress claim).');
  }
  if (f.urgency) {
    risk += 15;
    reasons.push('Artificial Urgency detected (countdown / immediate action pressure).');
  }
  if (f.secrecy) {
    risk += 20;
    reasons.push('Secrecy / Isolation tactic detected ("do not tell Dad / stay on line").');
  }
  if (f.moneyPull) {
    risk += 20;
    reasons.push('Urgent Money Pull detected (UPI / immediate transfer demand).');
  }
  if (f.victimPanic) {
    risk += 10;
    reasons.push('Victim vocal/verbal panic spike detected.');
  }

  // Trigger L4 Active Reality Verification whenever Crisis + MoneyPull OR >= 2 coercion markers fire
  const activeCount = [f.crisis, f.urgency, f.secrecy, f.moneyPull].filter(Boolean).length;
  const shouldEscalateToL4 = (f.crisis && f.moneyPull) || activeCount >= 2;

  const status = shouldEscalateToL4
    ? 'TRIGGERED'
    : activeCount === 1 || f.victimPanic
      ? 'CAUTION'
      : 'MONITORING';

  return {
    telemetry: {
      layer: 'L2',
      name: 'Coercion & Panic Engine',
      status,
      riskContribution: Math.min(risk, 45),
      latencyMs: Number(Math.max(elapsedMs, 1).toFixed(2)),
      reasons: reasons.length > 0 ? reasons : ['Streaming audio monitored — no coercion markers yet.'],
      lastUpdated: new Date().toISOString(),
    },
    shouldEscalateToL4,
    newlyDetectedMarkers,
  };
}

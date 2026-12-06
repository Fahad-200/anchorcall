import crypto from 'node:crypto';
import type { RelativeProfile } from '../data/familyVault';
import type {
  CybercrimeReport1930,
  ExtractedEntities,
  LayerId,
  PipelineSession,
} from '../types/pipeline';

const UPI_REGEX = /\b[a-zA-Z0-9._-]{2,}@(?:okaxis|okicici|okhdfcbank|oksbi|ybl|ibl|axl|paytm|upi|icici|hdfcbank|sbi)\b/gi;
const PHONE_REGEX = /(?:\+91[\s-]?)?[6-9]\d{9}\b/g;
const AMOUNT_REGEX = /(?:₹|rs\.?\s*|inr\s*)?(\d{1,3}(?:,\d{2,3})+|\d{4,7})\s*(?:rupees|rs|inr)?/gi;
const AUTHORITY_REGEX = /\b(police|cbi|cyber\s*cell|customs|inspector|magistrate|court|fir)\b/gi;

export function extractEntitiesFromText(entities: ExtractedEntities, text: string): boolean {
  let changed = false;

  const pushUnique = (list: string[], val: string) => {
    const cleaned = val.trim();
    if (cleaned && !list.some((item) => item.toLowerCase() === cleaned.toLowerCase())) {
      list.push(cleaned);
      changed = true;
    }
  };

  for (const match of text.matchAll(UPI_REGEX)) {
    pushUnique(entities.upiIds, match[0]);
  }
  for (const match of text.matchAll(PHONE_REGEX)) {
    pushUnique(entities.phoneNumbers, match[0]);
  }
  for (const match of text.matchAll(AMOUNT_REGEX)) {
    const raw = match[1].replace(/,/g, '');
    const numeric = Number(raw);
    if (numeric >= 500 && numeric <= 5000000) {
      pushUnique(entities.amountsInr, `₹${numeric.toLocaleString('en-IN')}`);
    }
  }
  for (const match of text.matchAll(AUTHORITY_REGEX)) {
    pushUnique(entities.claimedAuthorities, match[0].toUpperCase());
  }

  return changed;
}

export function engageLayer5CircuitBreaker(
  session: PipelineSession,
  relative: RelativeProfile,
  confirmationReason: string,
  cooldownSeconds: number
): void {
  const now = Date.now();
  const unlocksAt = new Date(now + cooldownSeconds * 1000).toISOString();

  session.state = 'SCAM_CONFIRMED';
  session.riskScore = 98;
  session.upiLock = {
    locked: true,
    reason: `SCAM CONFIRMED — Mandatory ${cooldownSeconds}-second UPI Cooling-Off Lock active to protect funds.`,
    lockedAt: new Date(now).toISOString(),
    unlocksAt,
    blockedAttempts: session.upiLock.blockedAttempts,
  };

  session.layers.L5 = {
    layer: 'L5',
    name: 'Circuit-Breaker & Money Lock',
    status: 'BLOCKED',
    riskContribution: 100,
    latencyMs: 1,
    reasons: [
      confirmationReason,
      `UPI transfer channel HARD-LOCKED until ${unlocksAt}.`,
      'Calming family reassurance voice queued; 1-tap AI Decoy Handover and 1930 Dossier ready.',
    ],
    lastUpdated: new Date(now).toISOString(),
  };

  session.victimDirective = {
    ringColor: 'RED_SCAM_STOPPED',
    headline: `STOP — THIS IS A SCAM! ${relative.name.toUpperCase()} IS SAFE`,
    subtext: confirmationReason,
    spokenGuidanceEnglish: `Stop immediately. Do not send any money. ${confirmationReason} You can hang up now, or tap the button to let AnchorCall take over the call.`,
    primaryButtons: [
      { action: 'TAKE_OVER_DECOY', label: 'I Am Scared — Take Over Call For Me' },
      { action: 'HANG_UP_AND_REPORT', label: 'Hang Up & Download 1930 Report' },
    ],
  };
}

export function checkUpiPaymentGuard(session: PipelineSession): {
  allowed: boolean;
  httpStatus: number;
  message: string;
  remainingSeconds: number;
} {
  // Block UPI during active L4 verification OR confirmed scam/decoy
  const hasActiveCooldown = Boolean(session.upiLock.locked && (!session.upiLock.unlocksAt || Date.parse(session.upiLock.unlocksAt) > Date.now()));
  const confirmedScamStillCooling = Boolean(
    (session.state === 'SCAM_CONFIRMED' || session.state === 'DECOY_ACTIVE') &&
    session.upiLock.unlocksAt && Date.parse(session.upiLock.unlocksAt) > Date.now()
  );
  const shouldHardBlock = hasActiveCooldown || session.state === 'VERIFYING_L4A' || session.state === 'VERIFYING_L4B' || confirmedScamStillCooling;

  if (!shouldHardBlock) {
    return {
      allowed: true,
      httpStatus: 200,
      message: 'Session verified safe. Payment channel open.',
      remainingSeconds: 0,
    };
  }

  session.upiLock.blockedAttempts += 1;

  let remainingSeconds = 120;
  if (session.upiLock.unlocksAt && Date.parse(session.upiLock.unlocksAt) > Date.now()) {
    remainingSeconds = Math.max(
      1,
      Math.ceil((new Date(session.upiLock.unlocksAt).getTime() - Date.now()) / 1000)
    );
  }

  return {
    allowed: false,
    httpStatus: 423, // HTTP 423 Locked
    message:
      session.state === 'VERIFYING_L4A' || session.state === 'VERIFYING_L4B'
        ? 'UPI paused for a few seconds while AnchorCall verifies your family member.'
        : `UPI TRANSFER BLOCKED: Active scam detected. Mandatory cooling-off lock (${remainingSeconds}s remaining).`,
    remainingSeconds,
  };
}

export function generate1930Dossier(
  session: PipelineSession,
  parentName: string,
  relative: RelativeProfile
): CybercrimeReport1930 {
  const triggeredLayers = (Object.keys(session.layers) as LayerId[]).filter((id) =>
    ['TRIGGERED', 'BLOCKED', 'TIMEOUT_FALLBACK'].includes(session.layers[id].status)
  );

  return {
    reportId: `NCRP-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    generatedAt: new Date().toISOString(),
    helpline: '1930',
    portal: 'https://cybercrime.gov.in',
    chakshuPortal: 'https://sancharsaathi.gov.in/sfc/',
    scamCategory: 'AI Voice-Cloned Family Emergency Impersonation',
    attackStage: 'Stage 02 - The Hook',
    victimName: parentName,
    impersonatedRelative: `${relative.name} (${relative.relationship})`,
    callerNumber: session.callMetadata.callerNumber,
    extractedEntities: session.extractedEntities,
    triggeredLayers,
    financialLossInr: 0,
    incidentSummary: `AnchorCall intercepted a real-time AI voice-clone impersonation attempt targeting ${parentName}. Caller impersonated ${relative.name} from ${session.callMetadata.callerNumber} using urgency/secrecy coercion. Blocked at ${triggeredLayers.join(' -> ')} with ₹0 financial loss.`,
    keyTranscriptEvidence: session.transcript.filter((t) => t.speaker !== 'SYSTEM').slice(-12),
  };
}

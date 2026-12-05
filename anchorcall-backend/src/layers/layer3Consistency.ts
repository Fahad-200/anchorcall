import type { LayerTelemetry, PipelineSession } from '../types/pipeline';
import type { RelativeProfile } from '../data/familyVault';

const INDIAN_CITIES = ['delhi', 'mumbai', 'hyderabad', 'chennai', 'kolkata', 'pune', 'noida', 'gurugram', 'jaipur'];
const HINDI_CODE_SWITCH_MARKERS = ['paise', 'paisa', 'turant', 'jaldi', 'bhejo', 'abhi', 'mat batao', 'sun rahe ho', 'ghabrao mat'];

export function evaluateLayer3Consistency(
  session: PipelineSession,
  relative: RelativeProfile,
  callerText: string,
  turnLagMs?: number,
  geminiAnomaly?: { signalType: string; evidenceQuote: string }
): LayerTelemetry {
  const start = performance.now();
  const nowIso = new Date().toISOString();

  if (session.faults.bypassL3FlawlessDeepfake) {
    return {
      layer: 'L3',
      name: 'Acoustic & Profile Consistency',
      status: 'BYPASSED',
      riskContribution: 0,
      latencyMs: Number((performance.now() - start).toFixed(2)),
      reasons: [
        'Fault Injection Active: Flawless next-gen voice clone + consistent location — L3 bypassed; L4 Active Reality Gate will intercept.',
      ],
      lastUpdated: nowIso,
    };
  }

  const existingReasons = new Set(
    session.layers.L3.status === 'MONITORING' ? [] : session.layers.L3.reasons
  );
  let risk = session.layers.L3.riskContribution;

  // 1. Check geographic contradiction against Family Vault
  const lower = callerText.toLowerCase();
  const verifiedCityLower = relative.currentVerifiedCity.toLowerCase();
  for (const city of INDIAN_CITIES) {
    if (lower.includes(city) && city !== verifiedCityLower) {
      existingReasons.add(
        `Profile Contradiction: Caller claims "${city.toUpperCase()}", but Family Vault verifies ${relative.name} is in ${relative.currentVerifiedCity} (${relative.currentRoutine}).`
      );
      risk = Math.max(risk, 22);
    }
  }

  // Treat language mismatch as a gentle identity-check cue, never as proof of fraud.
  const hindiMarkers = HINDI_CODE_SWITCH_MARKERS.filter((marker) => lower.includes(marker));
  const profileExpectsRegionalLanguage = relative.comfortableLanguages?.some((language) => language.toLowerCase() === 'kannada');
  if (profileExpectsRegionalLanguage && hindiMarkers.length >= 2) {
    existingReasons.add(
      `Language-context cue: caller used Hindi phrases (${hindiMarkers.slice(0, 3).join(', ')}) while the saved profile says family calls normally use ${relative.nativeLanguage} or English. Language and accent can vary; verify through a saved contact before acting.`
    );
    risk = Math.max(risk, 7);
  }

  // 2. Check unnatural turn-taking / voice-clone synthesis lag (> 950 ms)
  if (typeof turnLagMs === 'number' && turnLagMs >= 950) {
    existingReasons.add(
      `Acoustic Turn-Lag Anomaly: ${turnLagMs} ms response latency consistent with real-time voice-cloning pipeline.`
    );
    risk += 15;
  }

  // 3. Apply Gemini 4 Live acoustic/profile tool signal if present
  if (geminiAnomaly) {
    existingReasons.add(`Gemini Live L3 (${geminiAnomaly.signalType}): ${geminiAnomaly.evidenceQuote}`);
    risk += 15;
  }

  const reasons = Array.from(existingReasons);
  const cappedRisk = Math.min(risk, 30);
  const status = cappedRisk >= 18 ? 'TRIGGERED' : cappedRisk > 0 ? 'CAUTION' : 'MONITORING';

  return {
    layer: 'L3',
    name: 'Acoustic & Profile Consistency',
    status,
    riskContribution: cappedRisk,
    latencyMs: Number(Math.max(performance.now() - start, 1).toFixed(2)),
    reasons:
      reasons.length > 0
        ? reasons
        : ['No acoustic cadence or Family Vault contradictions detected so far.'],
    lastUpdated: nowIso,
  };
}

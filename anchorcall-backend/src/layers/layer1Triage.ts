import type { CallMetadata, FaultInjectionConfig, LayerTelemetry } from '../types/pipeline';
import type { RelativeProfile } from '../data/familyVault';

export function evaluateLayer1Triage(
  metadata: CallMetadata,
  relative: RelativeProfile,
  faults: FaultInjectionConfig
): LayerTelemetry {
  const start = performance.now();
  const nowIso = new Date().toISOString();

  if (faults.bypassL1HackedSim) {
    return {
      layer: 'L1',
      name: 'Context & Call-Graph Triage',
      status: 'BYPASSED',
      riskContribution: 0,
      latencyMs: Number((performance.now() - start).toFixed(2)),
      reasons: [
        'Fault Injection Active: Caller spoofed/compromised real SIM number — L1 bypassed; handing off to L2/L3/L4.',
      ],
      lastUpdated: nowIso,
    };
  }

  const reasons: string[] = [];
  let risk = 0;

  if (!metadata.isKnownContactNumber && metadata.callerNumber !== relative.savedPhone) {
    risk += 18;
    reasons.push(
      `Caller (${metadata.callerNumber}) does not match saved number for ${relative.name} (${relative.savedPhone}).`
    );
  }

  if (metadata.isVoip) {
    risk += 12;
    reasons.push('Call originates from an unverified VoIP / masked gateway.');
  }

  if (metadata.callHourLocal < 6 || metadata.callHourLocal >= 23) {
    risk += 8;
    reasons.push(`Unusual late-night call hour (${metadata.callHourLocal}:00 local).`);
  }

  if (metadata.upiAppOpenedMidCall) {
    risk += 20;
    reasons.push('CRITICAL CONTEXT: Victim opened a UPI / banking payment app while on an active call.');
  }

  const status = risk >= 25 ? 'TRIGGERED' : risk > 0 ? 'CAUTION' : 'CLEAN';
  if (reasons.length === 0) {
    reasons.push('Caller metadata matches known contact graph; passive monitoring active.');
  }

  return {
    layer: 'L1',
    name: 'Context & Call-Graph Triage',
    status,
    riskContribution: Math.min(risk, 35),
    latencyMs: Number((performance.now() - start).toFixed(2)),
    reasons,
    lastUpdated: nowIso,
  };
}

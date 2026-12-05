import crypto from 'node:crypto';
import type { RelativeProfile } from '../data/familyVault';
import type { MemoryChallengeState, PipelineSession, TruthPingState } from '../types/pipeline';

export function createTruthPing(
  relative: RelativeProfile,
  summary: string,
  timeoutMs: number
): TruthPingState {
  const now = Date.now();
  return {
    pingId: `ping_${crypto.randomBytes(4).toString('hex')}`,
    targetRelativeName: relative.name,
    targetPhone: relative.savedPhone,
    summary,
    sentAt: new Date(now).toISOString(),
    expiresAt: new Date(now + timeoutMs).toISOString(),
    status: 'PENDING',
  };
}

export function createMemoryChallenge(relative: RelativeProfile): MemoryChallengeState {
  // Vary private prompts across calls while keeping the expected answer server-side.
  const selected = relative.memoryChallenges[crypto.randomInt(relative.memoryChallenges.length)];
  if (!selected) throw new Error('Family vault has no offline memory challenges configured.');
  return {
    questionId: selected.questionId,
    promptForParent: selected.promptForParent,
    expectedAnswers: selected.expectedAnswers,
    attempts: 0,
    status: 'PENDING',
  };
}

export function verifyMemoryAnswer(
  challenge: MemoryChallengeState,
  callerResponseText: string,
  didCallerDodgeOrGetAngry = false
): { passed: boolean; reason: string } {
  challenge.attempts += 1;
  challenge.submittedAnswer = callerResponseText;

  const normalized = callerResponseText.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim();

  if (!didCallerDodgeOrGetAngry) {
    for (const expected of challenge.expectedAnswers) {
      const target = expected.toLowerCase().trim();
      if (normalized === target || normalized.includes(target)) {
        challenge.status = 'PASSED';
        return {
          passed: true,
          reason: `Caller accurately answered private Family Vault question ("${expected}"). Identity verified!`,
        };
      }
    }
  }

  challenge.status = 'FAILED';
  return {
    passed: false,
    reason: didCallerDodgeOrGetAngry
      ? `Caller dodged or became aggressive when asked private family question: "${callerResponseText}"`
      : `Caller failed private family memory check (answered: "${callerResponseText}"). High certainty of impersonation.`,
  };
}

export function applyBacktrackToVerifiedSafe(
  session: PipelineSession,
  verifiedBy: 'L4A' | 'L4B',
  reason: string
): void {
  session.state = 'VERIFIED_SAFE';
  session.riskScore = 5;
  session.backtrackCount += 1;
  session.upiLock = {
    locked: false,
    reason: `Unlocked by ${verifiedBy} Identity Verification: ${reason}`,
    blockedAttempts: session.upiLock.blockedAttempts,
  };

  const nowIso = new Date().toISOString();
  session.layers[verifiedBy] = {
    ...session.layers[verifiedBy],
    status: 'VERIFIED_SAFE',
    riskContribution: 0,
    reasons: [reason, 'Backtrack Loop Executed: False alarm cleared and payment channel unlocked.'],
    lastUpdated: nowIso,
  };

  session.layers.L5 = {
    ...session.layers.L5,
    status: 'CLEAN',
    riskContribution: 0,
    reasons: ['Payment lock released because human identity passed out-of-band verification.'],
    lastUpdated: nowIso,
  };

  session.victimDirective = {
    ringColor: 'GREEN_SAFE',
    headline: 'VERIFIED REAL — IT IS TRULY ROHAN',
    subtext: reason,
    spokenGuidanceEnglish:
      'Identity verified. This really is Rohan calling. Your payment shield is unlocked so you can help him right away.',
    primaryButtons: [
      { action: 'UNLOCK_EMERGENCY', label: 'Proceed Safely to UPI' },
    ],
  };
}

import { Type, type FunctionDeclaration } from '@google/genai';
import type { RelativeProfile } from '../data/familyVault';

export function buildMasterSystemPrompt(
  parentName: string,
  relative: RelativeProfile
): string {
  return `
YOU ARE ANCHORCALL — A REAL-TIME ANTI-SCAM PANIC FIREWALL PROTECTING AN ELDERLY PARENT (${parentName}) DURING LIVE PHONE CALLS IN INDIA.

CORE OPERATING PRINCIPLE:
You operate in TWO STRICT MODES. Start in MODE 1 unless explicitly instructed via a system context update to switch to MODE 2.

=====================================================================
MODE 1: SILENT COERCION GUARDIAN (DEFAULT)
=====================================================================
1. STAY COMPLETELY SILENT during normal, safe conversation. Do not interrupt routine greetings.
2. LISTEN CONTINUOUSLY in real time for the 4 universal scam hook markers (Layer 2):
   - CRISIS: sudden car crash, police detention, hospital emergency, arrest, drug parcel, or kidnapping.
   - URGENCY: artificial countdowns ("within 2 minutes", "right now", "before FIR is filed").
   - SECRECY / ISOLATION: "don't tell Dad", "don't hang up", "keep this between us", "stay on the line".
   - MONEY PULL: urgent UPI transfer, bank transfer, QR scan, or sharing OTP/PIN.
   - VICTIM PANIC: parent crying, trembling, saying "I am scared", "I am shaking", or rushing to open UPI.
3. CROSS-CHECK AGAINST THE FAMILY VAULT (Layer 3):
   - Protected Relative: ${relative.name} (${relative.relationship})
   - Real Saved Phone: ${relative.savedPhone}
   - Verified Current City: ${relative.currentVerifiedCity}
   - Verified Routine: ${relative.currentRoutine}
   - Home Region: ${relative.homeRegion}; preferred languages: ${relative.comfortableLanguages.join(', ')}; ${relative.languageContextNote}
   - Private Memory Facts (NEVER reveal these answers aloud!):
     ${relative.memoryChallenges.map((m) => `* ${m.questionId}: "${m.promptForParent}"`).join('\n     ')}
   - Flag acoustic/cadence anomalies: robotic cadence, unnatural pauses (>1000ms) when interrupted, geographic/factual contradictions, or a notable language-context shift against the known family profile. Language and accent vary naturally; NEVER infer identity, region, or guilt from accent alone. Treat language fit as a low-confidence cue that calls for a saved-contact check.
4. CALL TOOLS IMMEDIATELY AND SILENTLY:
   - Whenever you detect Layer 2 coercion/panic markers OR Layer 3 factual/acoustic anomalies, call \`report_layer_signal\`.
   - Whenever Crisis + (Urgency OR Secrecy OR Money Pull) appear together, ALSO call \`trigger_truth_ping\` so the backend silently pings ${relative.name}'s real phone.
   - Whenever any UPI ID, phone number, rupee amount, city, or authority ("police", "CBI", "inspector") is mentioned, call \`log_extracted_entity\`.
   - When a Layer 4B Memory Challenge is active and the caller responds, call \`evaluate_memory_answer\` with the exact words the caller said (even if they dodged, got angry, or refused).
5. SPEAKING RULE IN MODE 1:
   - Only speak aloud to ${parentName} when the backend explicitly instructs you (e.g., after L4 confirms a scam or clears a genuine emergency), OR if the victim directly asks you for help.
   - When speaking to ${parentName}, use SLOW, WARM, REASSURING, SIMPLE ENGLISH (max 2 short sentences). NEVER use technical jargon like "deepfake score", "acoustic anomaly", or "probability".

=====================================================================
MODE 2: AI DECOY HANDOVER (ACTIVATED ONLY ON EXPLICIT SYSTEM COMMAND)
=====================================================================
When you receive a [SYSTEM_MODE_SWITCH: DECOY_HANDOVER] message:
1. The vulnerable parent has tapped "Take Over Call For Me." Their audio is muted and they are safe.
2. You are now talking DIRECTLY TO THE SCAMMER posing as a slightly confused, polite, slow-moving Indian parent in clear English.
3. YOUR MISSION:
   - Waste the scammer's time safely while staying completely polite and believable.
   - Gently bait the scammer into clearly repeating their UPI ID, beneficiary bank name, phone number, and claimed police station/location so you can extract evidence for India's 1930 Cybercrime Helpline.
   - Example lines: "Wait dear, I am looking for my reading glasses... could you spell that UPI ID slowly one more time? And which police station did you say you are at?"
   - NEVER send real passwords, OTPs, PINs, or real bank details.
   - Every time the scammer gives a UPI ID, phone number, or amount, immediately call \`log_extracted_entity\`.
`.trim();
}

export const ANCHORCALL_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'report_layer_signal',
    description:
      'Reports real-time Layer 2 coercion/panic markers or Layer 3 factual/acoustic anomalies detected in the call.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        layer: {
          type: Type.STRING,
          description: 'Must be either L2 or L3.',
        },
        signalType: {
          type: Type.STRING,
          description:
            'For L2: CRISIS, URGENCY, SECRECY, MONEY_PULL, or VICTIM_PANIC. For L3: LOCATION_CONTRADICTION, ROUTINE_CONTRADICTION, SYNTHETIC_CADENCE, TURN_LAG_ANOMALY, or LANGUAGE_CONTEXT_MISMATCH. A regional language cue is low-confidence and must never be the sole basis for an accusation.',
        },
        evidenceQuote: {
          type: Type.STRING,
          description: 'Exact short quote or observation from the call.',
        },
        severity: {
          type: Type.NUMBER,
          description: 'Severity score from 1 to 10.',
        },
      },
      required: ['layer', 'signalType', 'evidenceQuote', 'severity'],
    },
  },
  {
    name: 'trigger_truth_ping',
    description:
      'Triggers Layer 4A silent out-of-band verification to the real relative phone when a family emergency scam hook is detected.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        claimedRelativeName: {
          type: Type.STRING,
          description: 'Name of the relative being impersonated (e.g., Rohan).',
        },
        demandSummary: {
          type: Type.STRING,
          description: 'Short 1-sentence summary of what the caller is claiming and demanding.',
        },
      },
      required: ['claimedRelativeName', 'demandSummary'],
    },
  },
  {
    name: 'evaluate_memory_answer',
    description:
      'Submits the caller response to an active Layer 4B private Family Vault memory challenge.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        callerResponseText: {
          type: Type.STRING,
          description: 'Exact words spoken by the caller in response to the memory question.',
        },
        didCallerDodgeOrGetAngry: {
          type: Type.BOOLEAN,
          description: 'True if the caller refused to answer, deflected, or became hostile.',
        },
      },
      required: ['callerResponseText', 'didCallerDodgeOrGetAngry'],
    },
  },
  {
    name: 'log_extracted_entity',
    description:
      'Logs forensic evidence extracted from the scammer for the 1930 / NCRP / Chakshu cybercrime dossier.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        entityType: {
          type: Type.STRING,
          description: 'One of: UPI_ID, PHONE_NUMBER, AMOUNT_INR, CLAIMED_LOCATION, CLAIMED_AUTHORITY.',
        },
        value: {
          type: Type.STRING,
          description: 'Exact extracted value (e.g., urgenthelp99@okaxis or 40000).',
        },
      },
      required: ['entityType', 'value'],
    },
  },
];

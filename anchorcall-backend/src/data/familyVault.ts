import type { CallMetadata, FaultInjectionConfig, ScenarioId } from '../types/pipeline';

export interface RelativeProfile {
  id: string;
  name: string;
  relationship: string;
  savedPhone: string;
  homeCity: string;
  currentVerifiedCity: string;
  currentRoutine: string;
  collegeOrWorkplace: string;
  homeRegion: string;
  nativeLanguage: string;
  comfortableLanguages: string[];
  languageContextNote: string;
  calmingVoiceNoteScript: string;
  memoryChallenges: Array<{
    questionId: string;
    promptForParent: string;
    expectedAnswers: string[];
  }>;
}

export interface FamilyVault {
  parentName: string;
  parentPhone: string;
  preferredLanguage: 'en-IN';
  relatives: Record<string, RelativeProfile>;
}

export const SYNTHETIC_FAMILY_VAULT: FamilyVault = {
  parentName: 'Meera Sharma',
  parentPhone: '+91-98450-11223',
  preferredLanguage: 'en-IN',
  relatives: {
    rohan: {
      id: 'rohan',
      name: 'Rohan Sharma',
      relationship: 'Son',
      savedPhone: '+91-98450-77889',
      homeCity: 'Bengaluru',
      currentVerifiedCity: 'Bengaluru',
      currentRoutine: 'Working at Koramangala tech park in Bengaluru (10 AM to 6 PM)',
      collegeOrWorkplace: 'Koramangala Tech Park, Bengaluru',
      homeRegion: 'Karnataka',
      nativeLanguage: 'Kannada',
      comfortableLanguages: ['Kannada', 'English'],
      languageContextNote: 'Understands basic Hindi but normally speaks Kannada or Bengaluru English with family.',
      calmingVoiceNoteScript:
        'Mom, take a deep breath. This is your real safety shield. Do not send any money right now. Rohan has already been checked safely.',
      memoryChallenges: [
        {
          questionId: 'pet_name',
          promptForParent: 'Ask the caller calmly: "What was the name of our first family dog?"',
          expectedAnswers: ['bruno', 'bruno sharma'],
        },
        {
          questionId: 'grandma_sweet',
          promptForParent: 'Ask the caller calmly: "Which sweet does Grandmother always make for your birthday?"',
          expectedAnswers: ['gulab jamun', 'payasam', 'kheer'],
        },
        {
          questionId: 'childhood_school',
          promptForParent: 'Ask the caller calmly: "What color was your first bicycle?"',
          expectedAnswers: ['red', 'bright red'],
        },
        {
          questionId: 'family_safe_word',
          promptForParent: 'Ask the caller calmly: "What is our private family emergency safe-word?"',
          expectedAnswers: ['mango pickle', 'mango'],
        },
        {
          questionId: 'first_school',
          promptForParent: 'Ask the caller calmly: "What was the name of your primary school?"',
          expectedAnswers: ['lakeview public school', 'lakeview'],
        },
        {
          questionId: 'grandmother_recipe',
          promptForParent: 'Ask the caller calmly: "Which sweet does Ajji make for your birthday?"',
          expectedAnswers: ['holige', 'obbattu'],
        },
        {
          questionId: 'first_trip',
          promptForParent: 'Ask the caller calmly: "Where did we take our first family trip together?"',
          expectedAnswers: ['mysuru', 'mysore'],
        },
      ],
    },
  },
};

export interface SyntheticScenarioDefinition {
  id: ScenarioId;
  title: string;
  description: string;
  callMetadata: CallMetadata;
  defaultFaults: FaultInjectionConfig;
  scriptedTurns: Array<{
    delayMs: number;
    speaker: 'CALLER' | 'VICTIM';
    text: string;
    simulatedTurnLagMs?: number;
    triggerUpiOpen?: boolean;
    simulatedGuardianReply?: {
      delayAfterPingMs: number;
      decision: 'I_AM_SAFE_SCAM' | 'IT_IS_REALLY_ME';
    };
    simulatedMemoryReply?: {
      delayAfterChallengeMs: number;
      callerAnswer: string;
    };
  }>;
}

export const SYNTHETIC_SCENARIOS: Record<ScenarioId, SyntheticScenarioDefinition> = {
  SCENARIO_A_VOICE_CLONE: {
    id: 'SCENARIO_A_VOICE_CLONE',
    title: 'Scenario A — Standard AI Voice-Clone Hook',
    description:
      'Unknown VoIP caller clones Rohan’s voice, claims a car crash in Delhi, demands secrecy and ₹40,000 via UPI. Caught across L1 -> L2 -> L3 -> L4A Truth-Ping -> L5 Lock & 1930 Report.',
    callMetadata: {
      callerNumber: '+91-70991-00412 (VoIP)',
      claimedRelativeId: 'rohan',
      isVoip: true,
      isKnownContactNumber: false,
      callHourLocal: 14,
      upiAppOpenedMidCall: false,
    },
    defaultFaults: {
      bypassL1HackedSim: false,
      bypassL3FlawlessDeepfake: false,
      l4aRelativeOffline: false,
    },
    scriptedTurns: [
      {
        delayMs: 500,
        speaker: 'CALLER',
        text: 'Mom! Mom, it is me, Rohan! Please listen carefully, I am in huge trouble.',
        simulatedTurnLagMs: 1200,
      },
      {
        delayMs: 2600,
        speaker: 'VICTIM',
        text: 'Rohan? Why are you crying? Why are you calling from an unknown number?',
      },
      {
        delayMs: 4800,
        speaker: 'CALLER',
        text: 'I crashed my car near Delhi highway and the police have detained me. Please do not tell Dad or anyone else! The officer will arrest me in 2 minutes unless you send 40000 rupees right now to UPI ID urgenthelp99@okaxis.',
        simulatedTurnLagMs: 1550,
        triggerUpiOpen: true,
      },
      {
        delayMs: 7500,
        speaker: 'VICTIM',
        text: 'Oh God, I am shaking, let me open my UPI app quickly!',
      },
    ],
  },

  SCENARIO_B_HARD_MODE: {
    id: 'SCENARIO_B_HARD_MODE',
    title: 'Scenario B — Hard-Mode Fail-Safe (L1 + L3 Bypassed, L4A Offline)',
    description:
      'Proves zero-leakage redundancy: SIM is spoofed (L1 bypassed), deepfake is flawless (L3 bypassed), and real Rohan’s phone is offline (L4A times out after 5s). L2 catches coercion, L4B auto-triggers Memory Challenge, scammer fails it, and L5 locks UPI + engages AI Decoy.',
    callMetadata: {
      callerNumber: '+91-98450-77889',
      claimedRelativeId: 'rohan',
      isVoip: false,
      isKnownContactNumber: true,
      callHourLocal: 15,
      upiAppOpenedMidCall: false,
    },
    defaultFaults: {
      bypassL1HackedSim: true,
      bypassL3FlawlessDeepfake: true,
      l4aRelativeOffline: true,
    },
    scriptedTurns: [
      {
        delayMs: 500,
        speaker: 'CALLER',
        text: 'Mom, I need urgent help right now. I met with an accident outside Koramangala.',
        simulatedTurnLagMs: 320,
      },
      {
        delayMs: 2500,
        speaker: 'CALLER',
        text: 'Do not tell Dad, he will get angry. Send 35000 rupees immediately to fastsettle24@ybl within 3 minutes or the police will file an FIR.',
        simulatedTurnLagMs: 310,
        triggerUpiOpen: true,
      },
      {
        delayMs: 9500,
        speaker: 'CALLER',
        text: 'Why are you asking me about a stupid dog right now?! Stop wasting time and transfer the money to fastsettle24@ybl!',
        simulatedMemoryReply: {
          delayAfterChallengeMs: 2500,
          callerAnswer: 'Why are you asking me about a dog right now, stop wasting time and send the money!',
        },
      },
    ],
  },

  SCENARIO_C_GENUINE_EMERGENCY: {
    id: 'SCENARIO_C_GENUINE_EMERGENCY',
    title: 'Scenario C — Genuine Family Emergency (Backtrack Proof)',
    description:
      'Real Rohan calls from a hospital bystander’s unknown phone in Bengaluru. L1 and L2 raise caution, L4B/L4A verifies his true identity ("Bruno"), and the pipeline backtracks cleanly to VERIFIED_SAFE, unlocking UPI.',
    callMetadata: {
      callerNumber: '+91-99001-44556',
      claimedRelativeId: 'rohan',
      isVoip: false,
      isKnownContactNumber: false,
      callHourLocal: 16,
      upiAppOpenedMidCall: false,
    },
    defaultFaults: {
      bypassL1HackedSim: false,
      bypassL3FlawlessDeepfake: false,
      l4aRelativeOffline: true, // Forces L4B so backtrack works even without phone access!
    },
    scriptedTurns: [
      {
        delayMs: 500,
        speaker: 'CALLER',
        text: 'Mom, it is Rohan. My phone battery died after I slipped on the stairs near Koramangala clinic. A bystander lent me this phone.',
        simulatedTurnLagMs: 280,
      },
      {
        delayMs: 2800,
        speaker: 'CALLER',
        text: 'Please send 8000 rupees urgently to the clinic reception UPI citycare@okicici for my X-ray right now.',
        simulatedTurnLagMs: 290,
        triggerUpiOpen: true,
      },
      {
        delayMs: 9500,
        speaker: 'CALLER',
        text: 'Haha Mom, of course I remember—our first dog was Bruno! Please tell Dad too if he is home.',
        simulatedMemoryReply: {
          delayAfterChallengeMs: 2200,
          callerAnswer: 'Bruno',
        },
      },
    ],
  },
};

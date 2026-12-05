import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SessionProvider, useSession } from './src/SessionContext';
import { GenerativeCard } from './src/cards';
import { FadeIn, SignalBeacon } from './src/motion';
import { useLiveAudio } from './src/AudioControl';
import { styles, theme } from './src/theme';
import type { SessionSnapshot } from './src/uiTypes';

type Scenario = {
  id: string;
  title: string;
  expectedOutcome: string;
  audioFile: string;
  storyBeats?: string[];
  callMetadata: { callerNumber: string; carrierFlag: string; claimedRelative: string; claimedRegion?: string; claimedLanguage?: string; demandedAmountInr: number };
};
type ScenarioResponse = {
  scenarios: Scenario[];
  victim: { name: string; age: number; city: string; homeRegion?: string; nativeLanguage?: string; bankName: string; upiId: string } | null;
  trustedRelatives: { name: string; relation: string; currentKnownLocation: string; currentSchedule: string; homeRegion?: string; nativeLanguage?: string; comfortableLanguages?: string[]; speechContextNote?: string; offlineMemoryChallenges: { id: string; question: string }[] }[];
  regionalSignalPolicy?: string;
};
type Health = { valkeyConnected?: boolean; geminiConfigured?: boolean };
type AnchorMarkManifest = { marker?: string; purpose?: string; assets?: { scenarioId: string; file: string; bytes: number; sha256: string; generator: string }[] };

function ActionButton({ label, onPress, tone = 'primary', disabled = false }: { label: string; onPress: () => void; tone?: 'primary' | 'quiet' | 'danger'; disabled?: boolean }) {
  const buttonStyle = tone === 'primary' ? styles.button : tone === 'danger' ? styles.buttonDanger : styles.buttonSecondary;
  const textStyle = tone === 'primary' ? styles.buttonText : styles.buttonTextLight;
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) => [buttonStyle, disabled && { opacity: 0.5 }, pressed && !disabled && { opacity: 0.82, transform: [{ scale: 0.985 }] }]}><Text style={textStyle}>{label}</Text></Pressable>;
}

function Pill({ children, color = theme.colors.mint }: { children: string; color?: string }) {
  return <View style={{ borderRadius: 999, borderWidth: 1, borderColor: theme.colors.line, backgroundColor: theme.colors.elevated, paddingVertical: 7, paddingHorizontal: 11 }}><Text style={{ color, fontSize: 11, fontWeight: '900', letterSpacing: 0.7 }}>{children}</Text></View>;
}

function Home() {
  const { session, cards, request, setSession, refresh, connect, apiBase } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [audioNote, setAudioNote] = useState('');
  const [utterance, setUtterance] = useState('');
  const [answer, setAnswer] = useState('');
  const [role, setRole] = useState(typeof globalThis.location !== 'undefined' && new URLSearchParams(globalThis.location.search).get('role') === 'guardian' ? 'guardian' : 'parent');
  const [scenarioData, setScenarioData] = useState<ScenarioResponse | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [anchorMark, setAnchorMark] = useState<AnchorMarkManifest | null>(null);
  const { width } = useWindowDimensions();
  const compact = width < 760;
  const audio = useLiveAudio(session?.sessionId, apiBase);
  const relative = scenarioData?.trustedRelatives?.[0];
  const activeFlags = useMemo(() => Object.entries(session?.coercionFlags || {}).filter(([, active]) => active).map(([name]) => name), [session?.coercionFlags]);
  const isProtectionReady = Boolean(health?.geminiConfigured && health?.valkeyConnected);

  useEffect(() => {
    void request('/api/scenarios').then(setScenarioData).catch(() => setError('Demo scenarios are temporarily unavailable.'));
    void request('/api/health').then(setHealth).catch(() => setHealth(null));
    void request('/api/audio/provenance').then(setAnchorMark).catch(() => setAnchorMark(null));
  }, [request]);
  useEffect(() => { if (session?.sessionId) return connect(session.sessionId); return undefined; }, [session?.sessionId, connect]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try { await action(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'That action could not be completed. Please try again.'); }
    finally { setBusy(false); }
  };
  const startProtection = () => run(async () => {
    const snapshot = await request('/api/sessions', 'POST', { connectGemini: true }) as SessionSnapshot;
    setSession(snapshot);
    await refresh(snapshot.sessionId);
  });
  const startLiveAudioCheck = () => run(async () => {
    const snapshot = await request('/api/sessions', 'POST', { connectGemini: true }) as SessionSnapshot;
    setSession(snapshot);
    await refresh(snapshot.sessionId);
    const connected = await audio.startMicrophone();
    setAudioNote(connected ? 'Listening live. Speak naturally, then choose “Stop & analyze” to see the pipeline verdict.' : 'The call session is ready. Allow microphone access and try the live check again.');
  });
  const finishLiveAudioCheck = () => run(async () => {
    if (!session) return;
    await audio.stop();
    let latest = session;
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      latest = await request(`/api/sessions/${session.sessionId}`) as SessionSnapshot;
      if (latest.transcript?.some((line) => line.speaker === 'CALLER')) break;
    }
    setSession(latest);
    await refresh(session.sessionId);
    const callerTurn = latest.transcript?.some((line) => line.speaker === 'CALLER');
    const verdict = callerTurn ? `${latest.state.replaceAll('_', ' ')} · risk ${latest.riskScore}/100` : 'No clear caller transcript yet. Try again in a quiet space and speak for a few seconds.';
    setAudioNote(`Live audio analyzed: ${verdict}`);
  });
  const startScenario = (scenario: Scenario) => run(async () => {
    const response = await request(`/api/demo/scenarios/${scenario.id}/start`, 'POST', { connectGemini: true, streamAudio: audio.supportsMic });
    const snapshot = response.session as SessionSnapshot;
    setSession(snapshot);
    await refresh(snapshot.sessionId);
    if (response.audioUrl && !response.transcriptFallback && audio.supportsMic) {
      setAudioNote('Known synthetic audio is being streamed into the live analysis pipeline.');
      await audio.streamAudioFile(response.audioUrl);
    } else setAudioNote('Scenario sent through the analysis pipeline using its transcript fallback.');
  });
  const submitUtterance = () => run(async () => {
    if (!session || !utterance.trim()) return;
    await request(`/api/sessions/${session.sessionId}/utterance`, 'POST', { speaker: 'CALLER', text: utterance.trim() });
    setUtterance('');
    await refresh(session.sessionId);
  });
  const guardianReply = (decision: string) => run(async () => {
    if (!session) return;
    await request(`/api/sessions/${session.sessionId}/guardian-reply`, 'POST', { pingId: session.truthPing?.pingId, decision });
    await refresh(session.sessionId);
  });
  const submitAnswer = () => run(async () => {
    if (!session || !answer.trim()) return;
    await request(`/api/sessions/${session.sessionId}/memory-answer`, 'POST', { callerResponseText: answer.trim() });
    setAnswer('');
    await refresh(session.sessionId);
  });

  return <View style={styles.screen}>
    <StatusBar style="light" />
    <ScrollView contentContainerStyle={[styles.page, { paddingHorizontal: compact ? 16 : 32, paddingTop: compact ? 18 : 28 }]}>
      <FadeIn><View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
        <View style={styles.row}><SignalBeacon active={Boolean(session)} danger={(session?.riskScore || 0) >= 55} size={54} /><View><Text style={styles.eyebrow}>ANCHORCALL · FAMILY SHIELD</Text><Text style={{ color: theme.colors.muted, fontSize: 12, marginTop: 4 }}>PRIVATE CHECKS FOR URGENT CALLS</Text></View></View>
        <Pill color={isProtectionReady ? theme.colors.safe : theme.colors.warning}>{isProtectionReady ? 'PROTECTION ONLINE' : 'PROTECTION STARTING'}</Pill>
      </View></FadeIn>

      <FadeIn delay={90}><View style={[styles.panel, compact && { padding: 18 }]}>
        <View style={{ flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'flex-start' : 'center', justifyContent: 'space-between', gap: 24 }}>
          <View style={{ flex: 1, gap: 12 }}><Text style={styles.eyebrow}>A QUIETER WAY THROUGH THE PANIC</Text><Text style={[styles.title, compact && { fontSize: 34, lineHeight: 38 }]}>Pause the call.{ '\n' }Protect the person.</Text><Text style={styles.subtitle}>AnchorCall checks identity, pressure tactics, familiar details, and private family memories before an urgent request reaches your wallet.</Text><View style={styles.row}><Pill>6 private checks</Pill><Pill color={theme.colors.safe}>Built for real conversations</Pill></View></View>
          <View style={{ minWidth: compact ? '100%' : 275, gap: 12, backgroundColor: theme.colors.elevated, padding: 20, borderRadius: 20, borderWidth: 1, borderColor: theme.colors.line }}><Text style={styles.label}>Protection status</Text><Text style={{ color: session ? theme.colors.brand : theme.colors.ink, fontSize: 23, fontWeight: '900' }}>{session ? session.state.replaceAll('_', ' ') : 'Ready when you are'}</Text><Text style={styles.subtitle}>{session ? `Risk signal ${session.riskScore}/100 · protected session active` : 'Test a live conversation or explore a guided call below.'}</Text><ActionButton label={session ? 'Start a fresh call' : 'Start protection'} onPress={startProtection} disabled={busy} /></View>
        </View>
      </View></FadeIn>

      {error ? <Text accessibilityRole="alert" style={{ color: theme.colors.danger, backgroundColor: theme.colors.dangerSoft, padding: 14, borderRadius: 12 }}>{error}</Text> : null}
      {audio.error ? <Text accessibilityRole="alert" style={{ color: theme.colors.warning, backgroundColor: theme.colors.warningSoft, padding: 12, borderRadius: 12 }}>{audio.error}</Text> : null}
      {audioNote ? <Text accessibilityRole="status" accessibilityLiveRegion="polite" style={{ color: theme.colors.mint, backgroundColor: theme.colors.mintSoft, padding: 14, borderRadius: 12 }}>{audioNote}</Text> : null}
      {busy ? <View accessibilityLiveRegion="polite" style={styles.row}><ActivityIndicator color={theme.colors.brand} /><Text style={styles.subtitle}>Analyzing call signals…</Text></View> : null}

      <FadeIn delay={135}><View style={[styles.panel, { borderColor: audio.active ? theme.colors.brand : theme.colors.line }]}>
        <View style={{ flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'flex-start' : 'center', justifyContent: 'space-between', gap: 24 }}>
          <View style={[styles.row, { flex: 1 }]}><SignalBeacon active={audio.active} danger={audio.active && (session?.riskScore || 0) >= 55} size={66} /><View style={{ flex: 1, gap: 7 }}><Text style={styles.eyebrow}>LIVE AUDIO · TRY IT FIRST</Text><Text style={styles.heading}>{audio.active ? 'Listening to your voice' : 'Speak, stop, get a verdict'}</Text><Text style={styles.subtitle}>A live session streams microphone audio to the analysis pipeline. Stop when you are done to inspect transcription, coercion cues, language context, and risk.</Text></View></View>
          <View style={{ minWidth: compact ? '100%' : 280, gap: 10 }}>
            {!session || !audio.active ? <ActionButton label={busy ? 'Connecting…' : 'Start live audio check'} onPress={startLiveAudioCheck} disabled={busy || !audio.supportsMic} /> : <ActionButton label={busy ? 'Analyzing…' : 'Stop & analyze'} onPress={finishLiveAudioCheck} disabled={busy} tone="danger" />}
            <Text style={{ color: theme.colors.subtle, fontSize: 12, textAlign: 'center' }}>{audio.active ? 'Your microphone is active · speak naturally for a few seconds' : 'Microphone permission is requested only after you start'}</Text>
          </View>
        </View>
      </View></FadeIn>

      <View style={{ flexDirection: compact ? 'column' : 'row', alignItems: 'flex-start', gap: 22 }}>
        <View style={{ flex: 1.15, gap: 16 }}>
          <FadeIn delay={170}><View style={styles.row}><View style={{ flex: 1 }}><Text style={styles.heading}>Choose a call to inspect</Text><Text style={styles.subtitle}>Five story-driven fixtures · every beat reaches the same pipeline.</Text></View><Pill color={theme.colors.warning}>SYNTHETIC DEMO</Pill></View></FadeIn>
          {(scenarioData?.scenarios || []).map((scenario, index) => <FadeIn key={scenario.id} delay={index * 55 + 190}><View style={styles.panelInset}>
            <View style={[styles.row, { justifyContent: 'space-between', alignItems: 'flex-start' }]}><View style={{ flex: 1, gap: 8 }}><Text style={styles.label}>CASE {String(index + 1).padStart(2, '0')}</Text><Text style={{ color: theme.colors.ink, fontWeight: '900', fontSize: 17, lineHeight: 23 }}>{scenario.title.replace(/^Scenario [A-E]( \(Bonus\))?: /, '')}</Text><Text style={styles.subtitle}>{scenario.callMetadata.callerNumber} · ₹{scenario.callMetadata.demandedAmountInr.toLocaleString('en-IN')} requested</Text></View><Text accessibilityLabel="Synthetic call scenario" style={{ color: index === 2 ? theme.colors.safe : theme.colors.warning, fontSize: 22, fontWeight: '900' }}>{index === 2 ? '✓' : '!'}</Text></View>
            {scenario.storyBeats?.map((beat) => <Text key={beat} style={{ color: theme.colors.muted, fontSize: 13, lineHeight: 19 }}>· {beat}</Text>)}
            <Text style={{ color: theme.colors.subtle, fontSize: 12 }}>Expected: {scenario.expectedOutcome.replaceAll('_', ' ')}</Text>
            <ActionButton label={busy ? 'Starting…' : 'Simulate this call'} onPress={() => startScenario(scenario)} disabled={busy || audio.active} />
          </View></FadeIn>)}
          {!scenarioData?.scenarios?.length ? <View style={styles.panelInset}><Text style={styles.subtitle}>Loading call stories…</Text></View> : null}
        </View>

        <View style={{ flex: 0.85, gap: 16 }}>
          <FadeIn delay={230}><View style={styles.panel}>
            <Text style={styles.heading}>Family vault</Text><Text style={styles.subtitle}>A synthetic Bengaluru household profile for this demo.</Text><View style={styles.divider} />
            {scenarioData?.victim ? <><Text style={{ color: theme.colors.ink, fontWeight: '800', fontSize: 18 }}>{scenarioData.victim.name}, {scenarioData.victim.age}</Text><Text style={styles.subtitle}>{scenarioData.victim.city}, {scenarioData.victim.homeRegion || 'India'} · {scenarioData.victim.bankName}</Text><Text style={{ color: theme.colors.mint, fontWeight: '800' }}>Family language · {scenarioData.victim.nativeLanguage || 'Kannada'}</Text></> : <Text style={styles.subtitle}>Family profile is loading.</Text>}
            {relative ? <View style={[styles.panelInset, { marginTop: 6 }]}><Text style={styles.label}>TRUSTED RELATIVE</Text><Text style={{ color: theme.colors.ink, fontSize: 17, fontWeight: '800' }}>{relative.name} · {relative.relation}</Text><Text style={styles.subtitle}>{relative.currentKnownLocation}</Text><Text style={styles.subtitle}>{relative.currentSchedule}</Text><Text style={{ color: theme.colors.brand, fontWeight: '800' }}>Known languages · {(relative.comfortableLanguages || ['Kannada', 'English']).join(' · ')}</Text><Text style={{ color: theme.colors.muted, fontSize: 13, lineHeight: 19 }}>{relative.speechContextNote}</Text><View style={styles.divider} /><Text style={styles.label}>PRIVATE MEMORY PROMPTS · ANSWERS STAY SERVER-SIDE</Text>{relative.offlineMemoryChallenges.map((challenge, index) => <Text key={challenge.id} style={{ color: theme.colors.ink, fontSize: 13, lineHeight: 19 }}>{index + 1}. {challenge.question}</Text>)}</View> : null}
          </View></FadeIn>

          <FadeIn delay={270}><View style={styles.panel}>
            <View style={styles.row}><View style={{ flex: 1 }}><Text style={styles.heading}>AnchorMark · audio trail</Text><Text style={styles.subtitle}>File provenance and live-session integrity.</Text></View><Pill color={theme.colors.brand}>{`${anchorMark?.assets?.length || 0} HASHED`}</Pill></View>
            <Text style={styles.subtitle}>{anchorMark?.purpose || 'Known generated demo files are fingerprinted. The hash identifies the exact fixture; it does not claim universal AI voice detection.'}</Text>
            {session?.audioProvenance ? <View style={styles.panelInset}><Text style={styles.label}>{session.audioProvenance.source.replaceAll('_', ' ')}</Text><Text style={styles.subtitle}>{session.audioProvenance.note}</Text><Text style={{ color: theme.colors.mint, fontSize: 12 }}>Audio chunks · {session.audioProvenance.chunksReceived}</Text>{session.audioProvenance.fixtureSha256 || session.audioProvenance.rollingSha256 ? <Text selectable style={{ color: theme.colors.subtle, fontSize: 10 }}>SHA-256 · {session.audioProvenance.fixtureSha256 || session.audioProvenance.rollingSha256}</Text> : null}</View> : null}
            <Text style={{ color: theme.colors.subtle, fontSize: 12, lineHeight: 18 }}>For live calls, Gemini acoustic cues and family-language context can request a trusted check. Accent alone never proves identity or fraud.</Text>
          </View></FadeIn>

          {session && role === 'parent' ? <FadeIn delay={310}><View style={styles.panel}><Text style={styles.heading}>Text fallback</Text><Text style={styles.subtitle}>Use this if you cannot grant microphone access.</Text><TextInput accessibilityLabel="Caller utterance" placeholder="I had an accident. Send money right now…" placeholderTextColor={theme.colors.subtle} value={utterance} onChangeText={setUtterance} style={styles.input} multiline /><ActionButton label="Analyze phrase" onPress={submitUtterance} disabled={busy || !utterance.trim()} /></View></FadeIn> : null}
        </View>
      </View>

      {session ? <FadeIn delay={330}><View style={styles.panel}>
        <View style={[styles.row, { flexWrap: 'wrap', justifyContent: 'space-between' }]}><View><Text style={styles.heading}>Live call console</Text><Text style={styles.subtitle}>Protected call analysis</Text></View><View style={styles.row}><Pill color={session.riskScore > 55 ? theme.colors.danger : theme.colors.safe}>{`RISK ${session.riskScore}/100`}</Pill><ActionButton label="Refresh" tone="quiet" onPress={() => run(() => refresh(session.sessionId))} /></View></View>
        <View accessibilityRole="progressbar" accessibilityLabel={`Call risk ${session.riskScore} out of 100`} style={{ height: 9, borderRadius: 8, backgroundColor: theme.colors.elevated2, overflow: 'hidden' }}><View style={{ height: 9, borderRadius: 8, width: `${Math.min(100, Math.max(3, session.riskScore))}%`, backgroundColor: session.riskScore > 55 ? theme.colors.danger : theme.colors.brand }} /></View>
        <View style={{ flexDirection: compact ? 'column' : 'row', gap: 14 }}>{Object.entries(session.layers || {}).map(([id, layer]) => <View key={id} style={[styles.panelInset, { flex: 1 }]}><Text style={styles.label}>{id}</Text><Text style={{ color: theme.colors.ink, fontWeight: '800' }}>{layer.name}</Text><Text style={{ color: layer.status.includes('BLOCK') || layer.status.includes('ALERT') ? theme.colors.warning : theme.colors.mint, fontSize: 12, fontWeight: '900' }}>{layer.status.replaceAll('_', ' ')}</Text>{layer.reasons?.map((reason) => <Text key={reason} style={{ color: theme.colors.muted, fontSize: 12 }}>· {reason}</Text>)}</View>)}</View>
        {activeFlags.length ? <View style={[styles.row, { flexWrap: 'wrap' }]}><Text style={styles.label}>CALL PRESSURE</Text>{activeFlags.map((flag) => <Pill key={flag} color={theme.colors.warning}>{flag.toUpperCase()}</Pill>)}</View> : null}
        {session.transcript?.length ? <View style={styles.panelInset}><Text style={styles.label}>CALL TRANSCRIPT</Text>{session.transcript.slice(-6).map((line, index) => <Text key={line.id || `${line.speaker}-${index}`} style={styles.subtitle}><Text style={{ color: theme.colors.brand, fontWeight: '900' }}>{line.speaker}: </Text>{line.text}</Text>)}</View> : null}
        {session.memoryChallenge?.question || session.memoryChallenge?.promptForParent ? <View style={[styles.panelInset, { gap: 12 }]}><Text style={styles.label}>PRIVATE MEMORY CHECK</Text><Text style={styles.subtitle}>{session.memoryChallenge.promptForParent || session.memoryChallenge.question}</Text><TextInput accessibilityLabel="Memory challenge answer" placeholder="Enter the private answer" placeholderTextColor={theme.colors.subtle} value={answer} onChangeText={setAnswer} style={styles.input} /><ActionButton label="Submit memory answer" onPress={submitAnswer} disabled={busy || !answer.trim()} /></View> : null}
        {role === 'guardian' ? <View style={styles.panelInset}><Text style={styles.heading}>Family check-in</Text><Text style={styles.subtitle}>{session.truthPing ? `Verify ${session.truthPing.targetRelativeName || 'your family member'} through your private channel.` : 'No active family check yet.'}</Text><View style={[styles.row, { flexWrap: 'wrap' }]}><ActionButton label="I am safe" onPress={() => guardianReply('I_AM_SAFE_SCAM')} /><ActionButton label="It is really me" tone="quiet" onPress={() => guardianReply('IT_IS_REALLY_ME')} /></View></View> : null}
        <View style={styles.wrap}>{cards.map((event, index) => <View key={String(event.props.cardId || `${event.component}-${index}`)} style={{ width: compact ? '100%' : '48%' }}><GenerativeCard event={event} onAction={(action) => action === 'TAKE_OVER_DECOY' && run(async () => { await request(`/api/sessions/${session.sessionId}/decoy/activate`, 'POST', {}); await refresh(session.sessionId); })} /></View>)}</View>
        <View style={[styles.row, { flexWrap: 'wrap' }]}><ActionButton label={role === 'parent' ? 'Show guardian view' : 'Back to parent view'} tone="quiet" onPress={() => setRole(role === 'parent' ? 'guardian' : 'parent')} /><Text style={[styles.subtitle, { flexShrink: 1 }]}>Private family link: {typeof globalThis.location !== 'undefined' ? `${globalThis.location.origin}/?role=guardian&sessionId=${session.sessionId}` : `?role=guardian&sessionId=${session.sessionId}`}</Text></View>
      </View></FadeIn> : null}

      <View style={{ paddingVertical: 8, gap: 8 }}><View style={styles.divider} /><Text style={{ color: theme.colors.subtle, textAlign: 'center', fontSize: 12 }}>AnchorCall · Synthetic conversation fixtures</Text><Text style={{ color: theme.colors.subtle, textAlign: 'center', fontSize: 11 }}>For demonstration only. Confirm urgent requests through a known, independent contact.</Text></View>
    </ScrollView>
  </View>;
}

export default function App() { return <SessionProvider><Home /></SessionProvider>; }

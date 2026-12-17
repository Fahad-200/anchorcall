import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SessionProvider, useSession } from './src/SessionContext';
import { useLiveAudio } from './src/AudioControl';
import { ThemeProvider, useTheme } from './src/theme';
import { apiFetch, getWsUrl, ApiError } from './src/api';
import { GenerativeCard } from './src/cards';
import type { SessionSnapshot, UiCardEvent } from './src/uiTypes';

type Scenario = {
  id: string;
  title: string;
  audioFile: string;
  expectedOutcome?: string;
  callMetadata?: { callerNumber?: string; claimedRelative?: string; demandedAmountInr?: number };
};
type ScenarioResponse = { scenarios: Scenario[]; victim?: { name?: string }; trustedRelatives?: { name?: string; relation?: string }[] };
type Ping = { sessionId: string; pingId: string; targetRelativeName?: string; summary?: string; expiresAt?: string };
type SocketMessage = { type?: string; sessionId?: string; pingId?: string; payload?: any };

function formatCountdown(seconds: unknown): string {
  const numeric = Number(seconds);
  const safe = Number.isFinite(numeric) ? Math.max(0, Math.floor(numeric)) : 0;
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

function safeDisplay(value: unknown, fallback: string): string {
  if (typeof value !== 'string' && typeof value !== 'number') return fallback;
  const text = String(value).trim();
  if (!text || /^(undefined|null|nan|\[object object\])$/i.test(text)) return fallback;
  return text;
}

function scenarioLabel(scenario: Scenario): string {
  const labels: Record<string, string> = {
    scam_voice_clone: 'Urgent family emergency',
    scam_hard_mode: 'Caller ID impersonation',
    genuine_emergency: 'Real family emergency',
    scam_calm_handover: 'Unexpected hospital handover',
    regional_language_mismatch: 'Unexpected language change',
  };
  return labels[scenario.id] || 'Family call example';
}

function plainCallStatus(state: string | undefined, running: boolean): string {
  if (running && (!state || state === 'LISTENING' || state === 'CAUTION')) return 'Following the example call';
  switch (state) {
    case 'VERIFYING_L4A': return 'Checking with family';
    case 'VERIFYING_L4B': return 'Asking a family question';
    case 'SCAM_CONFIRMED':
    case 'DECOY_ACTIVE': return 'Payment paused for safety';
    case 'VERIFIED_SAFE': return 'Family check complete';
    case 'CAUTION': return 'Checking an urgent request';
    case 'LISTENING': return 'Listening';
    default: return running ? 'Connecting to the example' : 'Ready';
  }
}

function errorMessage(cause: unknown): string {
  return cause instanceof ApiError ? cause.message : 'That didn’t work. Please try again.';
}

function ActionButton({ label, onPress, disabled = false, background, foreground, secondary = false }: {
  label: string; onPress: () => void; disabled?: boolean; background?: string; foreground?: string; secondary?: boolean;
}) {
  const { theme } = useTheme();
  const [focused, setFocused] = useState(false);
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    style={({ pressed }) => ({ minHeight: 64, paddingHorizontal: 22, paddingVertical: 16, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: background || (secondary ? theme.colors.elevated : theme.colors.brand), borderWidth: focused || secondary ? 2 : 1, borderColor: focused ? theme.colors.focus : secondary ? theme.colors.line : 'transparent', opacity: disabled ? 0.5 : pressed ? 0.84 : 1 })}>
    <Text style={{ color: foreground || (secondary ? theme.colors.ink : theme.colors.black), fontFamily: theme.font.body, fontSize: 18, fontWeight: '800', textAlign: 'center' }}>{label}</Text>
  </Pressable>;
}

function ThemeToggle() {
  const { mode, theme, styles, toggleTheme } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={`Switch to ${mode === 'dark' ? 'light' : 'dark'} theme`} onPress={toggleTheme}
    style={[styles.themeToggle, { minHeight: 44, minWidth: 76 }]}><Text style={{ color: theme.colors.ink, fontWeight: '700', fontSize: 13 }}>{mode === 'dark' ? 'Light' : 'Dark'}</Text></Pressable>;
}

function CallRing({ children, color, size }: { children: React.ReactNode; color: string; size: number }) {
  const pulse = useRef(new Animated.Value(0)).current;
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => { if (alive) setReduced(enabled); }).catch(() => undefined);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => { alive = false; subscription.remove(); };
  }, []);
  useEffect(() => {
    if (reduced) { pulse.setValue(0); return; }
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 1800, useNativeDriver: Platform.OS !== 'web' }),
      Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: Platform.OS !== 'web' }),
    ]));
    animation.start();
    return () => animation.stop();
  }, [pulse, reduced]);
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.14] });
  const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.26, 0] });
  return <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
    {!reduced ? <Animated.View pointerEvents="none" style={{ position: 'absolute', width: size, height: size, borderRadius: size, borderWidth: 2, borderColor: color, opacity, transform: [{ scale }] }} /> : null}
    <View style={{ width: size, height: size, borderRadius: size, borderWidth: 3, borderColor: color, backgroundColor: 'transparent', alignItems: 'center', justifyContent: 'center' }}>{children}</View>
  </View>;
}

function useGroundingVoice(session: SessionSnapshot | null, muteMicrophone: () => Promise<void>) {
  const lastKind = useRef<string>('');
  const controller = useRef<AbortController | null>(null);
  const player = useRef<HTMLAudioElement | null>(null);
  const objectUrl = useRef<string | null>(null);
  const stopPlayback = useCallback(() => {
    if (player.current) {
      player.current.onended = null;
      player.current.onerror = null;
      player.current.pause();
      player.current.removeAttribute('src');
      player.current.load();
      player.current = null;
    }
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = null;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  }, []);
  useEffect(() => {
    if (session?.state === 'DECOY_ACTIVE') {
      controller.current?.abort();
      stopPlayback();
      return;
    }
    const state = session?.state;
    const kind = state === 'VERIFYING_L4B' ? 'memory_check' : state === 'SCAM_CONFIRMED' || state === 'DECOY_ACTIVE' ? 'scam_stopped' : '';
    const key = kind && session?.sessionId ? `${session.sessionId}:${kind}` : '';
    if (!key || key === lastKind.current) return;
    lastKind.current = key;
    void muteMicrophone();
    controller.current?.abort();
    stopPlayback();
    controller.current = new AbortController();
    const currentController = controller.current;
    const fallbackText = kind === 'memory_check'
      ? 'Take your time. Ask one private family question. You do not need to rush or send money.'
      : `Stop and take a breath. ${session?.victimDirective?.headline || 'Your family member is safe.'} Your money is protected. You can safely hang up.`;
    const speakFallback = () => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(fallbackText);
      const voice = window.speechSynthesis.getVoices().find((item) => item.lang.toLowerCase().startsWith('en-in'));
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang || 'en-IN';
      window.speechSynthesis.speak(utterance);
    };
    void apiFetch('/api/voice/grounding', { method: 'POST', body: JSON.stringify({ kind }), signal: currentController.signal }, { timeoutMs: 4000, retries: 0 })
      .then(async (response) => {
        if (!response.ok || !(response.headers.get('content-type') || '').toLowerCase().includes('audio/')) throw new Error(`Grounding audio unavailable (${response.status}).`);
        const url = URL.createObjectURL(await response.blob());
        if (currentController.signal.aborted) { URL.revokeObjectURL(url); return; }
        objectUrl.current = url;
        const audioPlayer = new Audio(url);
        player.current = audioPlayer;
        const release = () => { if (objectUrl.current === url) { URL.revokeObjectURL(url); objectUrl.current = null; player.current = null; } };
        audioPlayer.onended = release;
        audioPlayer.onerror = release;
        await audioPlayer.play();
      }).catch((cause) => {
        if (currentController.signal.aborted) return;
        console.warn('[AnchorCall] Grounding voice unavailable; using browser speech', cause);
        speakFallback();
      });
    return () => { currentController.abort(); stopPlayback(); };
  }, [muteMicrophone, session?.sessionId, session?.state, session?.victimDirective?.headline, stopPlayback]);
}

function ParentScreen() {
  const { session, cards, setSession, refresh, connect, request, liveStatus } = useSession();
  const { theme, styles, mode } = useTheme();
  const { width } = useWindowDimensions();
  const compact = width < 760;
  const audio = useLiveAudio(session?.sessionId);
  const [scenarioData, setScenarioData] = useState<ScenarioResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [amount, setAmount] = useState('5000');
  const [upiId, setUpiId] = useState('rohan@upi');
  const [paymentResult, setPaymentResult] = useState<{ allowed: boolean; remainingSeconds: number; unlockAt: number } | null>(null);
  const paymentRef = useRef(paymentResult);
  const busyRef = useRef(false);
  const [complaint, setComplaint] = useState('');
  const [memoryReply, setMemoryReply] = useState('');
  const [presenterMode, setPresenterMode] = useState(typeof globalThis.location !== 'undefined' && new URLSearchParams(globalThis.location.search).get('demo') === '1');
  const [scenarioRunning, setScenarioRunning] = useState(false);
  const [elapsed, setElapsed] = useState('00:00');
  const tapTimes = useRef<number[]>([]);
  useGroundingVoice(session, audio.muteMicrophone);

  useEffect(() => { void request('/api/scenarios').then(setScenarioData).catch((cause) => { console.warn('[AnchorCall] Scenario examples could not be loaded', cause); setError('Call examples are unavailable right now. You can still start call protection.'); }); }, [request]);
  useEffect(() => { if (session?.sessionId) return connect(session.sessionId); return undefined; }, [session?.sessionId, connect]);
  useEffect(() => { paymentRef.current = paymentResult; }, [paymentResult]);
  useEffect(() => {
    const createdAt = session?.createdAt;
    if (!createdAt) return;
    const update = () => {
      const startedAt = Date.parse(createdAt);
      if (!Number.isFinite(startedAt)) { setElapsed('00:00'); return; }
      const total = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
      setElapsed(`${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`);
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [session?.createdAt]);
  const paymentCountdownActive = Boolean(paymentResult && !paymentResult.allowed && paymentResult.remainingSeconds > 0);
  useEffect(() => {
    const current = paymentRef.current;
    if (!current || current.allowed || current.remainingSeconds <= 0 || !current.unlockAt) return;
    const unlockAt = current.unlockAt;
    const update = () => setPaymentResult((latest) => {
      if (!latest) return null;
      const remainingSeconds = Math.max(0, Math.ceil((unlockAt - Date.now()) / 1000));
      return remainingSeconds === latest.remainingSeconds ? latest : { ...latest, remainingSeconds };
    });
    update();
    const timer = setInterval(update, 500);
    return () => clearInterval(timer);
  }, [paymentResult?.allowed, paymentResult?.unlockAt, paymentCountdownActive]);

  const withBusy = async (action: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true); setError('');
    try { await action(); }
    catch (cause) { console.warn('[AnchorCall] User action failed', cause); setError(errorMessage(cause)); }
    finally { busyRef.current = false; setBusy(false); }
  };

  const startCall = () => withBusy(async () => {
    setScenarioRunning(false);
    await audio.unlockAudio();
    const snapshot = await request('/api/sessions', 'POST', { connectGemini: true }) as SessionSnapshot;
    setSession(snapshot);
    await refresh(snapshot.sessionId);
    await audio.connectSocket(snapshot.sessionId);
    const microphoneStarted = await audio.startMicrophone(snapshot.sessionId);
    if (!microphoneStarted) setError('Your call shield is ready. Allow microphone access to listen live.');
  });

  const startScenario = (scenario: Scenario) => withBusy(async () => {
    await audio.unlockAudio();
    const response = await request(`/api/demo/scenarios/${scenario.id}/start`, 'POST', { connectGemini: true, streamAudio: audio.supportsMic });
    const snapshot = response.session as SessionSnapshot;
    setScenarioRunning(true);
    setSession(snapshot);
    await refresh(snapshot.sessionId);
    await audio.connectSocket(snapshot.sessionId);
    if (response.audioUrl && !response.transcriptFallback && audio.supportsMic) await audio.streamAudioFile(response.audioUrl, snapshot.sessionId);
    setPresenterMode(false);
  });

  const openPayment = () => withBusy(async () => {
    if (!session) {
      const snapshot = await request('/api/sessions', 'POST', { connectGemini: false }) as SessionSnapshot;
      setSession(snapshot);
      await refresh(snapshot.sessionId);
    }
    setPaymentOpen(true);
    setPaymentResult(null);
  });

  const attemptPayment = () => withBusy(async () => {
    const parsedAmount = Number(amount);
    if (!session || !Number.isFinite(parsedAmount) || parsedAmount <= 0 || !upiId.trim()) { setError('Enter a valid amount and UPI ID to continue.'); return; }
    try {
      await request(`/api/session/${encodeURIComponent(session.sessionId)}/upi-attempt`, 'POST', { amountInr: parsedAmount, recipientUpi: upiId.trim() });
      setPaymentResult({ allowed: true, remainingSeconds: 0, unlockAt: Date.now() });
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 423) {
        const data = cause.payload as { remainingSeconds?: number } | undefined;
        const seconds = Number(data?.remainingSeconds);
        const remainingSeconds = Number.isFinite(seconds) ? Math.min(3600, Math.max(0, Math.floor(seconds))) : 0;
        setPaymentResult({ allowed: false, remainingSeconds, unlockAt: Date.now() + remainingSeconds * 1000 });
      } else throw cause;
    }
  });

  const resolveMemory = (passed: boolean) => withBusy(async () => {
    if (!session) return;
    if (passed && !memoryReply.trim()) { setError('Enter the caller’s answer first so your family check can review it.'); return; }
    await request(`/api/session/${session.sessionId}/memory-answer`, 'POST', {
      callerResponseText: passed ? memoryReply.trim() : 'The caller refused or gave the wrong answer.',
      didCallerDodgeOrGetAngry: !passed,
    });
    setMemoryReply('');
    await refresh(session.sessionId);
  });

  const takeOver = () => withBusy(async () => {
    if (!session) return;
    await audio.muteMicrophone();
    await request(`/api/sessions/${session.sessionId}/decoy/activate`, 'POST', {});
    await refresh(session.sessionId);
  });

  const saveComplaint = () => withBusy(async () => {
    if (!session) return;
    const report = await request(`/api/session/${session.sessionId}/dossier`) as Record<string, any>;
    const text = [
      '1930 Cybercrime Helpline — Incident Summary',
      `Report reference: ${safeDisplay(report.reportId, 'AnchorCall incident')}`,
      `Helpline: ${safeDisplay(report.helpline, '1930')}`,
      `Incident: ${safeDisplay(report.incidentSummary, 'A suspicious caller impersonated a family member and requested money.')}`,
      `Caller number: ${safeDisplay(report.callerNumber || session.callMetadata?.callerNumber, 'Not available')}`,
      'No money was sent through this demonstration.',
      'If money was lost, contact your bank immediately and call 1930. Submit a report at cybercrime.gov.in.',
    ].join('\n');
    setComplaint(text);
    if (typeof document !== 'undefined') {
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const link = document.createElement('a');
      const url = URL.createObjectURL(blob);
      link.href = url; link.download = 'anchorcall-1930-summary.txt'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  });

  const resetDemo = () => withBusy(async () => {
    if (session) await request(`/api/session/${session.sessionId}/reset`, 'POST', {});
    await audio.stop();
    setSession(null); setPaymentResult(null); setComplaint(''); setPresenterMode(false); setScenarioRunning(false);
  });

  const onBrandTap = () => {
    const now = Date.now();
    tapTimes.current = [...tapTimes.current.filter((time) => now - time < 900), now];
    if (tapTimes.current.length >= 3) { setPresenterMode(true); tapTimes.current = []; }
  };

  const state = session?.state || 'IDLE';
  const verifying = state === 'VERIFYING_L4A' || state === 'VERIFYING_L4B';
  const memoryCheck = state === 'VERIFYING_L4B' && Boolean(session?.memoryChallenge?.promptForParent);
  const scamStopped = state === 'SCAM_CONFIRMED' || state === 'DECOY_ACTIVE';
  const verifiedSafe = state === 'VERIFIED_SAFE';
  const relativeName = safeDisplay(session?.callMetadata?.claimedRelativeId || scenarioData?.trustedRelatives?.[0]?.name, 'Rohan').replace(/^./, (char) => char.toUpperCase());
  const background = scamStopped ? theme.colors.safeSoft : verifying ? theme.colors.warningSoft : theme.colors.canvas;
  const scamExample = scenarioData?.scenarios.find((scenario) => scenario.id === 'scam_voice_clone');
  const realExample = scenarioData?.scenarios.find((scenario) => scenario.id === 'genuine_emergency');
  const visibleTranscript = (session?.transcript || []).filter((entry) => ['CALLER', 'VICTIM', 'AI_GUARDIAN', 'AI_DECOY'].includes(entry.speaker)).slice(-6);
  const visibleCards = cards.filter((card) => ['summary', 'confirm', 'choices', 'result', 'notice'].includes(card.component));

  return <View style={[styles.screen, { backgroundColor: background, minHeight: Platform.OS === 'web' ? '100dvh' as unknown as number : undefined }]}>
    <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
      <ScrollView contentContainerStyle={[styles.page, { width: '100%', maxWidth: 1180, paddingHorizontal: compact ? 16 : 28, paddingTop: 22, paddingBottom: 40, alignSelf: 'center' }]}>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="AnchorCall home" onPress={onBrandTap} style={[styles.row, { minHeight: 48 }]}>
          <View style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: theme.colors.brand, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: theme.colors.brand, fontSize: 20 }}>●</Text></View>
          <View><Text style={styles.eyebrow}>ANCHORCALL</Text><Text style={{ color: theme.colors.muted, fontSize: 13 }}>Family call shield</Text></View>
        </Pressable>
        <ThemeToggle />
      </View>

      <View style={[styles.panel, { alignItems: 'center', paddingVertical: compact ? 28 : 44, backgroundColor: theme.colors.surface }]}>
        <View accessibilityRole="status" accessibilityLiveRegion="polite" style={{ marginBottom: 20 }}>
          <CallRing size={compact ? 132 : 160} color={scamStopped ? theme.colors.safe : verifying ? theme.colors.warning : theme.colors.brand}>
          <Text style={{ color: theme.colors.ink, fontSize: 26, fontWeight: '800' }}>{session ? elapsed : '••:••'}</Text>
          <Text style={{ color: theme.colors.muted, fontSize: 13, marginTop: 4 }}>{plainCallStatus(session?.state, scenarioRunning)}</Text>
          </CallRing>
        </View>
        {session && liveStatus !== 'connected' ? <Text accessibilityRole="status" accessibilityLiveRegion="polite" style={{ color: theme.colors.warning, textAlign: 'center' }}>Reconnecting safely…</Text> : null}

        {scamStopped ? <>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.colors.safe, fontSize: compact ? 30 : 38, lineHeight: compact ? 37 : 46, textAlign: 'center' }]}>Stop and take a breath.</Text>
          <Text style={[styles.heading, { textAlign: 'center', marginTop: 8 }]}>{relativeName} just confirmed they are safe.</Text>
          <Text style={[styles.subtitle, { fontSize: 18, textAlign: 'center', marginTop: 12 }]}>This caller is pretending to be {relativeName}. Your money is protected. You can safely hang up.</Text>
          <View style={{ width: '100%', gap: 12, marginTop: 22 }}>
            <ActionButton label="Take over the call for me" onPress={takeOver} disabled={busy || state === 'DECOY_ACTIVE'} background={theme.colors.safe} foreground={theme.colors.black} />
            <ActionButton label="Save complaint for 1930" onPress={saveComplaint} disabled={busy} secondary />
          </View>
        </> : memoryCheck ? <>
          <Text accessibilityRole="header" style={[styles.title, { fontSize: compact ? 30 : 38, lineHeight: compact ? 37 : 46, textAlign: 'center' }]}>Quick family check</Text>
          <Text style={[styles.subtitle, { fontSize: 20, textAlign: 'center', marginTop: 12 }]}>Ask the caller: {safeDisplay(session?.memoryChallenge?.promptForParent, 'Ask a private family question.')}</Text>
          <TextInput accessibilityLabel="What did the caller answer?" placeholder="Type the answer you heard" placeholderTextColor={theme.colors.subtle} value={memoryReply} onChangeText={setMemoryReply} style={[styles.input, { width: '100%', marginTop: 16, minHeight: 58, fontSize: 18 }]} />
          <View style={{ width: '100%', gap: 12, marginTop: 14 }}>
            <ActionButton label="They answered right" onPress={() => resolveMemory(true)} disabled={busy} background={theme.colors.safe} foreground={theme.colors.black} />
            <ActionButton label="They refused or were wrong" onPress={() => resolveMemory(false)} disabled={busy} background={theme.colors.danger} foreground={theme.colors.black} />
          </View>
        </> : verifying ? <>
          <Text accessibilityRole="header" style={[styles.title, { fontSize: compact ? 30 : 38, lineHeight: compact ? 37 : 46, textAlign: 'center' }]}>Hold on. We are quietly checking with {relativeName} for you. Stay calm and don’t rush.</Text>
        </> : verifiedSafe ? <>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.colors.safe, fontSize: compact ? 30 : 38, lineHeight: compact ? 37 : 46, textAlign: 'center' }]}>Verified — it really is {relativeName}.</Text>
          <Text style={[styles.subtitle, { fontSize: 19, textAlign: 'center', marginTop: 12 }]}>Your family check is complete. You can help them safely.</Text>
          <View style={{ width: '100%', marginTop: 22 }}><ActionButton label="Pay via UPI" onPress={openPayment} disabled={busy} background={theme.colors.safe} foreground={theme.colors.black} /></View>
        </> : <>
          <Text accessibilityRole="header" style={[styles.title, { fontSize: compact ? 31 : 46, lineHeight: compact ? 38 : 54, textAlign: 'center' }]}>When a call turns urgent, pause and check.</Text>
          <Text style={[styles.subtitle, { fontSize: compact ? 17 : 20, textAlign: 'center', marginTop: 12, maxWidth: 760 }]}>Watch a family call example move from the caller’s words to a calm safety decision. This demo uses synthetic calls and never sends money.</Text>
          <View style={{ width: '100%', maxWidth: 740, gap: 12, marginTop: 24 }}>
            <ActionButton label={busy ? 'Starting example…' : 'Play urgent call example'} onPress={() => scamExample ? startScenario(scamExample) : setError('Call examples are still loading. Please try again in a moment.')} disabled={busy || !scamExample} />
            {!session ? <ActionButton label="Try a live microphone check" onPress={startCall} disabled={busy} secondary /> : null}
            {session ? <ActionButton label={audio.active ? 'Stop live microphone check' : 'Start live microphone check'} onPress={() => audio.active ? withBusy(() => audio.stop()) : withBusy(async () => { await audio.unlockAudio(); await audio.connectSocket(session.sessionId); const ok = await audio.startMicrophone(session.sessionId); if (!ok) throw new Error('Please allow microphone access and try again.'); })} disabled={busy} secondary /> : null}
          </View>
          <Text style={{ color: theme.colors.subtle, textAlign: 'center', fontSize: 13, marginTop: 10 }}>The microphone check listens in this browser. It does not intercept cellular calls.</Text>
        </>}

        {busy ? <View accessibilityLiveRegion="polite" style={[styles.row, { marginTop: 16 }]}><ActivityIndicator color={theme.colors.brand} /><Text style={styles.subtitle}>One moment…</Text></View> : null}
        {error ? <Text accessibilityRole="status" accessibilityLiveRegion="polite" style={[styles.subtitle, { color: theme.colors.danger, textAlign: 'center', marginTop: 14 }]}>{error}</Text> : null}
        {audio.error ? <Text accessibilityRole="status" accessibilityLiveRegion="polite" style={[styles.subtitle, { color: theme.colors.warning, textAlign: 'center', marginTop: 10 }]}>{audio.error}</Text> : null}
      </View>

      {!session && !paymentOpen ? <View style={styles.panel}>
        <Text accessibilityRole="header" style={styles.heading}>Try either kind of call</Text>
        <Text style={styles.subtitle}>Both examples run through a live session. The call content is synthetic.</Text>
        <View style={{ flexDirection: compact ? 'column' : 'row', gap: 12, width: '100%' }}>
          <View style={{ flex: 1 }}><ActionButton label={scamExample ? scenarioLabel(scamExample) : 'Loading call example…'} onPress={() => scamExample && startScenario(scamExample)} disabled={busy || !scamExample} secondary /></View>
          <View style={{ flex: 1 }}><ActionButton label={realExample ? scenarioLabel(realExample) : 'Loading real-call example…'} onPress={() => realExample && startScenario(realExample)} disabled={busy || !realExample} secondary /></View>
        </View>
        <View style={{ flexDirection: compact ? 'column' : 'row', gap: 12, width: '100%', marginTop: 4 }}>
          <View style={[styles.panelInset, { flex: 1 }]}><Text style={styles.label}>1 · Hear the call</Text><Text style={styles.subtitle}>Follow the short caller and family exchange.</Text></View>
          <View style={[styles.panelInset, { flex: 1 }]}><Text style={styles.label}>2 · Check with family</Text><Text style={styles.subtitle}>See a family check when the request needs verification.</Text></View>
          <View style={[styles.panelInset, { flex: 1 }]}><Text style={styles.label}>3 · See the outcome</Text><Text style={styles.subtitle}>A clear status explains whether the request is paused or cleared.</Text></View>
        </View>
      </View> : null}

      {session ? <View style={[styles.panel, { width: '100%' }]}>
        <View style={{ flexDirection: compact ? 'column' : 'row', gap: 18, alignItems: 'stretch' }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text accessibilityRole="header" style={styles.heading}>What was said</Text>
            <Text style={styles.subtitle}>Call transcript</Text>
            <View accessibilityRole="log" accessibilityLiveRegion="polite" style={[styles.panelInset, { marginTop: 12, minHeight: 170 }]}>
              {visibleTranscript.length ? visibleTranscript.map((entry, index) => <View key={entry.id || `${entry.speaker}-${index}`} style={{ gap: 3, paddingVertical: 7, borderBottomWidth: index === visibleTranscript.length - 1 ? 0 : 1, borderBottomColor: theme.colors.line }}>
                <Text style={{ color: theme.colors.brand, fontSize: 12, fontWeight: '800' }}>{entry.speaker === 'CALLER' ? 'CALLER' : entry.speaker === 'VICTIM' ? 'FAMILY MEMBER' : 'ANCHORCALL'}</Text>
                <Text style={styles.subtitle}>{safeDisplay(entry.text, 'Audio received.')}</Text>
              </View>) : <Text style={styles.subtitle}>{scenarioRunning ? 'The call is connecting. The conversation will appear here.' : 'Start an example to see the conversation here.'}</Text>}
            </View>
          </View>
          <View style={{ flex: 0.7, minWidth: 0, gap: 12 }}>
            <Text accessibilityRole="header" style={styles.heading}>Family status</Text>
            {visibleCards.length ? visibleCards.map((event) => <GenerativeCard key={String(event.props.cardId || event.component)} event={event as UiCardEvent} />) : <View accessibilityRole="status" style={styles.panelInset}><Text style={styles.subtitle}>The call status will appear here as the example progresses.</Text></View>}
            <Text style={{ color: theme.colors.subtle, fontSize: 13 }}>Demo only · Synthetic call · No payment is made</Text>
          </View>
        </View>
      </View> : null}

      {paymentOpen ? <View style={styles.panel}>
        {paymentResult ? <>
          <Text accessibilityRole="header" style={[styles.heading, { fontSize: 25, textAlign: 'center' }]}>{paymentResult.allowed ? 'Payment allowed' : 'Payment paused for your safety'}</Text>
          {!paymentResult.allowed ? <Text accessibilityRole="timer" style={[styles.title, { fontSize: 42, textAlign: 'center' }]}>{`${formatCountdown(paymentResult.remainingSeconds)} remaining`}</Text> : null}
          <ActionButton label="Close" onPress={() => { setPaymentOpen(false); setPaymentResult(null); }} secondary />
        </> : <>
          <Text accessibilityRole="header" style={styles.heading}>Send money by UPI</Text>
          <Text style={styles.subtitle}>This demo checks whether it is safe to continue. It does not transfer money.</Text>
          <TextInput accessibilityLabel="Recipient UPI ID" placeholder="name@bank" placeholderTextColor={theme.colors.subtle} value={upiId} onChangeText={setUpiId} autoCapitalize="none" style={[styles.input, { minHeight: 54, fontSize: 18 }]} />
          <TextInput accessibilityLabel="Amount in rupees" placeholder="Amount in rupees" placeholderTextColor={theme.colors.subtle} value={amount} onChangeText={setAmount} keyboardType="numeric" style={[styles.input, { minHeight: 54, fontSize: 18 }]} />
          <View style={{ gap: 10 }}><ActionButton label="Check and continue" onPress={attemptPayment} disabled={busy || !amount || !upiId.trim()} /><ActionButton label="Cancel" onPress={() => setPaymentOpen(false)} secondary /></View>
        </>}
      </View> : null}

      {complaint ? <View accessibilityRole="status" style={styles.panel}><Text accessibilityRole="header" style={styles.heading}>Your complaint summary is ready</Text><Text selectable style={[styles.subtitle, { fontSize: 17 }]}>{complaint}</Text></View> : null}

      {presenterMode ? <View style={styles.panel}>
        <View style={[styles.row, { justifyContent: 'space-between' }]}><Text accessibilityRole="header" style={styles.heading}>Call examples</Text><Pressable accessibilityRole="button" accessibilityLabel="Close call examples" onPress={() => setPresenterMode(false)} style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: theme.colors.ink, fontSize: 22 }}>×</Text></Pressable></View>
        {(scenarioData?.scenarios || []).map((scenario) => <ActionButton key={safeDisplay(scenario.id, 'scenario')} label={scenarioLabel(scenario)} onPress={() => startScenario(scenario)} disabled={busy} secondary />)}
        {session ? <ActionButton label="Reset demo call" onPress={resetDemo} disabled={busy} secondary /> : null}
      </View> : null}

      <Text style={{ textAlign: 'center', color: theme.colors.subtle, fontSize: 14, paddingHorizontal: 10 }}>Pause urgent requests. Check with family through a number you already trust.</Text>
    </ScrollView>
  </View>;
}

function GuardianScreen() {
  const { theme, styles, mode } = useTheme();
  const [connected, setConnected] = useState(false);
  const [ping, setPing] = useState<Ping | null>(null);
  const [replying, setReplying] = useState(false);
  const [message, setMessage] = useState('Your family shield is ready. We will alert you if someone needs a quick check.');
  const retry = useRef(500);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const socket = useRef<WebSocket | null>(null);
  const activePingId = useRef<string | null>(null);
  const replyLock = useRef(false);
  const seenPingIds = useRef(new Set<string>());
  activePingId.current = ping?.pingId || null;
  useEffect(() => {
    let stopped = false;
    const connect = () => {
      if (stopped) return;
      const ws = new WebSocket(getWsUrl('/ws/guardian'));
      socket.current = ws;
      ws.onopen = () => { if (stopped) return; setConnected(true); setMessage('Your family shield is ready. We will alert you if someone needs a quick check.'); retry.current = 500; };
      ws.onmessage = (event) => {
        if (stopped) return;
        try {
          const data = JSON.parse(String(event.data)) as SocketMessage;
          if (data.type === 'TRUTH_PING_DISPATCHED' && typeof data.sessionId === 'string' && typeof data.payload?.pingId === 'string') {
            const next = { sessionId: data.sessionId, pingId: data.payload.pingId, targetRelativeName: safeDisplay(data.payload.targetRelativeName, 'your family member'), summary: safeDisplay(data.payload.summary, ''), expiresAt: safeDisplay(data.payload.expiresAt, '') };
            setPing((current) => {
              if (current?.pingId === next.pingId) return current;
              replyLock.current = false;
              return next;
            });
            setReplying((current) => current && activePingId.current === next.pingId ? current : false);
            setMessage('Please answer using a different way to contact your family member.');
            if (!seenPingIds.current.has(next.pingId)) {
              seenPingIds.current.add(next.pingId);
              if (seenPingIds.current.size > 100) seenPingIds.current.delete(seenPingIds.current.values().next().value as string);
              if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate?.([300, 150, 300]);
            }
          }
          if (data.type === 'GUARDIAN_REPLY_ACCEPTED' && (!data.pingId || data.pingId === activePingId.current)) { replyLock.current = false; setPing(null); setReplying(false); setMessage('Your family member has been notified. Thank you for checking.'); }
        } catch { /* Ignore an invalid event and keep listening. */ }
      };
      ws.onerror = () => ws.close();
      ws.onclose = () => {
        if (stopped) return;
        replyLock.current = false;
        setReplying(false);
        setConnected(false);
        if (!stopped) {
          const delay = retry.current; retry.current = Math.min(retry.current * 2, 15000);
          retryTimer.current = setTimeout(connect, delay);
        }
      };
    };
    connect();
    return () => { stopped = true; if (retryTimer.current) clearTimeout(retryTimer.current); socket.current?.close(); };
  }, []);

  const reply = (decision: 'I_AM_SAFE' | 'ITS_REALLY_ME') => {
    if (!ping || replyLock.current || socket.current?.readyState !== WebSocket.OPEN) return;
    replyLock.current = true;
    setReplying(true);
    try {
      if (socket.current?.readyState !== WebSocket.OPEN) { replyLock.current = false; setReplying(false); return; }
      socket.current.send(JSON.stringify({ type: 'GUARDIAN_REPLY', sessionId: ping.sessionId, pingId: ping.pingId, decision }));
      } catch (cause) { console.warn('[AnchorCall] Guardian reply failed', cause); replyLock.current = false; setReplying(false); setMessage('Connection lost. Reconnecting safely…'); }
  };
  return <View style={[styles.screen, { minHeight: Platform.OS === 'web' ? '100dvh' as unknown as number : undefined }]}>
    <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
    <ScrollView contentContainerStyle={[styles.page, { width: '100%', maxWidth: 640, paddingHorizontal: 18, paddingTop: 24, paddingBottom: 32, alignSelf: 'center' }]}>
      <View style={[styles.row, { justifyContent: 'space-between' }]}><View><Text style={styles.eyebrow}>ANCHORCALL</Text><Text style={styles.heading}>Family check-in</Text></View><ThemeToggle /></View>
      <View style={[styles.panel, { minHeight: 350, justifyContent: 'center' }]}>
        {ping ? <>
          <Text accessibilityRole="alert" accessibilityLiveRegion="assertive" style={[styles.title, { fontSize: 32, lineHeight: 40, textAlign: 'center' }]}>Urgent check for your family</Text>
          <Text style={[styles.subtitle, { fontSize: 20, textAlign: 'center', marginVertical: 18 }]}>{`Someone claiming to be ${safeDisplay(ping.targetRelativeName, 'your family member')} is asking for urgent money right now.`}</Text>
          <View style={{ gap: 12 }}>
            <ActionButton label="I am safe — it’s a scam" onPress={() => reply('I_AM_SAFE')} disabled={replying || !connected} background={theme.colors.safe} foreground={theme.colors.black} />
            <ActionButton label="It’s really me — a real emergency" onPress={() => reply('ITS_REALLY_ME')} disabled={replying || !connected} secondary />
          </View>
        </> : <>
          <Text accessibilityRole="header" style={[styles.title, { fontSize: 32, lineHeight: 40, textAlign: 'center' }]}>Your family shield is {connected ? 'ready' : 'reconnecting'}.</Text>
          <Text accessibilityRole="status" accessibilityLiveRegion="polite" style={[styles.subtitle, { fontSize: 19, textAlign: 'center', marginTop: 16 }]}>{message}</Text>
          <View style={{ alignSelf: 'center', marginTop: 22, padding: 12, borderRadius: 99, backgroundColor: theme.colors.elevated }}><Text style={{ color: connected ? theme.colors.safe : theme.colors.warning, fontWeight: '700' }}>{connected ? 'Connected' : 'Waiting for a secure connection'}</Text></View>
        </>}
      </View>
    </ScrollView>
  </View>;
}

function RoutedApp() {
  const guardian = typeof globalThis.location !== 'undefined' && globalThis.location.pathname.replace(/\/$/, '') === '/guardian';
  return guardian ? <GuardianScreen /> : <ParentScreen />;
}

export default function App() {
  return <ThemeProvider><SessionProvider><RoutedApp /></SessionProvider></ThemeProvider>;
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { apiFetch, getWsUrl } from './api';

type AudioEvent = { type?: string; payload?: { mimeType?: string; data?: string } };
const TARGET_RATE = 16000;

function sendFrame(ws: WebSocket | null, message: unknown): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  try { ws.send(JSON.stringify(message)); return true; }
  catch (cause) { console.error('[AnchorCall] WebSocket send failed', cause); return false; }
}

function pcm16Base64(samples: Float32Array, inputRate: number) {
  const ratio = inputRate / TARGET_RATE;
  const outputLength = Math.floor(samples.length / ratio);
  const pcm = new Int16Array(outputLength);
  for (let i = 0; i < outputLength; i += 1) {
    const first = Math.floor(i * ratio);
    const last = Math.min(samples.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = first; j < last; j += 1) sum += samples[j] ?? 0;
    const value = Math.max(-1, Math.min(1, sum / Math.max(1, last - first)));
    pcm[i] = value < 0 ? value * 0x8000 : value * 0x7fff;
  }
  const bytes = new Uint8Array(pcm.buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  return btoa(binary);
}

function averageChannels(buffer: AudioBuffer) {
  const output = new Float32Array(buffer.length);
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i += 1) output[i] = (output[i] ?? 0) + (data[i] ?? 0) / buffer.numberOfChannels;
  }
  return output;
}

export function useLiveAudio(sessionId?: string) {
  const [active, setActive] = useState(false);
  const [error, setError] = useState('');
  const socket = useRef<WebSocket | null>(null);
  const context = useRef<AudioContext | null>(null);
  const micStream = useRef<MediaStream | null>(null);
  const processor = useRef<ScriptProcessorNode | null>(null);
  const micSource = useRef<MediaStreamAudioSourceNode | null>(null);
  const nextPlaybackTime = useRef(0);
  const activeRef = useRef(false);
  const closingRef = useRef(false);
  const reconnectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryMs = useRef(500);
  const socketPromise = useRef<Promise<WebSocket> | null>(null);
  const playbackSources = useRef(new Set<AudioBufferSourceNode>());
  const fixturePlayer = useRef<AudioBufferSourceNode | null>(null);
  const lifecycleToken = useRef(0);

  const getContext = useCallback(() => {
    if (typeof window === 'undefined' || !window.AudioContext) throw new Error('Web Audio is not available in this browser.');
    if (!context.current) context.current = new window.AudioContext();
    return context.current;
  }, []);

  const openSocket = useCallback(async (targetSessionId = sessionId) => {
    if (!targetSessionId) throw new Error('Start protection before connecting live audio.');
    if (socket.current?.readyState === WebSocket.OPEN) return socket.current;
    if (socket.current?.readyState === WebSocket.CONNECTING && socketPromise.current) return socketPromise.current;
    closingRef.current = false;
    const ws = new WebSocket(getWsUrl('/ws/parent', { sessionId: targetSessionId }));
    socket.current = ws;
    socketPromise.current = new Promise<WebSocket>((resolve, reject) => {
      let settled = false;
      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        ws.close();
        reject(new Error('The call connection timed out.'));
      }, 8000);
      ws.onopen = () => {
        clearTimeout(timeout);
        retryMs.current = 500;
        setError('');
        settled = true;
        resolve(ws);
      };
      ws.onerror = () => {
        clearTimeout(timeout);
        if (!settled) { settled = true; reject(new Error('Could not connect the call.')); }
      };
      ws.onclose = () => {
        clearTimeout(timeout);
        socketPromise.current = null;
        if (!settled) { settled = true; reject(new Error('The call connection closed.')); }
        if (activeRef.current && !closingRef.current) {
          setError('Connection lost. Reconnecting safely…');
          const delay = retryMs.current;
          retryMs.current = Math.min(retryMs.current * 2, 15000);
          reconnectTimer.current = setTimeout(() => { void openSocket().catch(() => undefined); }, delay);
        }
      };
    });
    ws.onmessage = (event) => {
      try {
        const message = JSON.parse(String(event.data)) as AudioEvent;
        if (message.type === 'AI_INTERRUPTED') {
          for (const source of playbackSources.current) { try { source.stop(); } catch { /* already ended */ } }
          playbackSources.current.clear();
          nextPlaybackTime.current = getContext().currentTime;
          return;
        }
        const data = message.payload?.data;
        if (message.type !== 'AI_AUDIO_CHUNK' || !data) return;
        const audioContext = getContext();
        const raw = atob(data);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
        const pcm = new Int16Array(bytes.buffer, 0, Math.floor(bytes.byteLength / 2));
        const audio = audioContext.createBuffer(1, pcm.length, 24000);
        const channel = audio.getChannelData(0);
        for (let i = 0; i < pcm.length; i += 1) channel[i] = (pcm[i] ?? 0) / (pcm[i] < 0 ? 0x8000 : 0x7fff);
        const source = audioContext.createBufferSource();
        source.buffer = audio;
        source.connect(audioContext.destination);
        playbackSources.current.add(source);
        source.onended = () => playbackSources.current.delete(source);
        const startAt = Math.max(audioContext.currentTime, nextPlaybackTime.current);
        source.start(startAt);
        nextPlaybackTime.current = startAt + audio.duration;
      } catch (cause) { console.warn('[AnchorCall] Could not play AI audio chunk', cause); }
    };
    try { return await socketPromise.current; }
    finally { if (socket.current === ws) socketPromise.current = null; }
  }, [getContext, sessionId]);

  const sendAudioBuffer = useCallback(async (buffer: AudioBuffer, targetSessionId?: string) => {
    const ws = await openSocket(targetSessionId);
    const audioContext = getContext();
    const mono = averageChannels(buffer);
    const packetSamples = Math.round(buffer.sampleRate * 0.1);
    for (let offset = 0; offset < mono.length; offset += packetSamples) {
      if (ws.readyState !== WebSocket.OPEN) throw new Error('The audio connection was interrupted.');
      const packet = mono.slice(offset, Math.min(offset + packetSamples, mono.length));
      if (!sendFrame(ws, { type: 'AUDIO_PCM_16K', data: pcm16Base64(packet, buffer.sampleRate) })) throw new Error('The audio connection was interrupted.');
      await new Promise((resolve) => setTimeout(resolve, (packet.length / buffer.sampleRate) * 1000));
    }
    await audioContext.resume();
    activeRef.current = true;
    setActive(true);
  }, [getContext, openSocket]);

  const startMicrophone = useCallback(async (targetSessionId?: string): Promise<boolean> => {
    setError('');
    if (Platform.OS !== 'web') { setError('Live microphone checking is available in the secure web app.'); return false; }
    const token = lifecycleToken.current;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access requires a secure page.');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      if (token !== lifecycleToken.current) { stream.getTracks().forEach((track) => track.stop()); return false; }
      micStream.current = stream;
      await openSocket(targetSessionId);
      if (token !== lifecycleToken.current) { stream.getTracks().forEach((track) => track.stop()); micStream.current = null; return false; }
      const audioContext = getContext();
      await audioContext.resume();
      if (token !== lifecycleToken.current) { stream.getTracks().forEach((track) => track.stop()); micStream.current = null; return false; }
      const source = audioContext.createMediaStreamSource(stream);
      const node = audioContext.createScriptProcessor(4096, 1, 1);
      node.onaudioprocess = (event) => {
        event.outputBuffer.getChannelData(0).fill(0);
        const liveSocket = socket.current;
        if (liveSocket?.readyState !== WebSocket.OPEN) return;
        const input = event.inputBuffer.getChannelData(0);
        if (!sendFrame(liveSocket, { type: 'AUDIO_PCM_16K', data: pcm16Base64(input, audioContext.sampleRate) })) setError((previous) => previous || 'Connection lost. Reconnecting safely…');
      };
      source.connect(node);
      node.connect(audioContext.destination);
      micSource.current = source;
      processor.current = node;
      activeRef.current = true;
      setActive(true);
      return true;
    } catch (cause) {
      console.error('[AnchorCall] Microphone could not start', cause);
      setError('Microphone could not start. Check permission and try again.');
      micStream.current?.getTracks().forEach((track) => track.stop());
      micStream.current = null;
      return false;
    }
  }, [getContext, openSocket]);

  const streamAudioFile = useCallback(async (url: string, targetSessionId?: string) => {
    setError('');
    if (Platform.OS !== 'web') { setError('Audio examples are available in the secure web app.'); return; }
    try {
      const response = await apiFetch(url);
      if (!response.ok || !(response.headers.get('content-type') || '').toLowerCase().startsWith('audio/')) throw new Error(`Audio example unavailable (${response.status}).`);
      const audioContext = getContext();
      await audioContext.resume();
      const buffer = await audioContext.decodeAudioData(await response.arrayBuffer());
      if (fixturePlayer.current) { try { fixturePlayer.current.stop(); } catch { /* already ended */ } fixturePlayer.current = null; }
      const player = audioContext.createBufferSource();
      player.buffer = buffer;
      player.connect(audioContext.destination);
      fixturePlayer.current = player;
      player.onended = () => { if (fixturePlayer.current === player) fixturePlayer.current = null; };
      player.start();
      await sendAudioBuffer(buffer, targetSessionId);
    } catch (cause) {
      if (fixturePlayer.current) { try { fixturePlayer.current.stop(); } catch { /* already ended */ } fixturePlayer.current = null; }
      console.error('[AnchorCall] Audio example could not be streamed', cause);
      setError('Audio example could not be played. You can still continue with call analysis.');
    }
  }, [getContext, sendAudioBuffer]);

  const connectSocket = useCallback((targetSessionId?: string) => openSocket(targetSessionId), [openSocket]);

  const muteMicrophone = useCallback(async () => {
    lifecycleToken.current += 1;
    processor.current?.disconnect();
    micSource.current?.disconnect();
    processor.current = null;
    micSource.current = null;
    micStream.current?.getTracks().forEach((track) => track.stop());
    micStream.current = null;
    activeRef.current = false;
    setActive(false);
    sendFrame(socket.current, { type: 'AUDIO_END' });
  }, []);

  const stop = useCallback(async () => {
    lifecycleToken.current += 1;
    closingRef.current = true;
    activeRef.current = false;
    if (reconnectTimer.current) clearTimeout(reconnectTimer.current);
    reconnectTimer.current = null;
    processor.current?.disconnect();
    micSource.current?.disconnect();
    processor.current = null;
    micSource.current = null;
    micStream.current?.getTracks().forEach((track) => track.stop());
    micStream.current = null;
    if (fixturePlayer.current) { try { fixturePlayer.current.stop(); } catch { /* already ended */ } fixturePlayer.current = null; }
    for (const source of playbackSources.current) { try { source.stop(); } catch { /* already ended */ } }
    playbackSources.current.clear();
    if (sendFrame(socket.current, { type: 'AUDIO_END' })) {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    socket.current?.close();
    socket.current = null;
    socketPromise.current = null;
    if (context.current && context.current.state !== 'closed') await context.current.close();
    context.current = null;
    setActive(false);
  }, []);

  const unlockAudio = useCallback(async () => {
    if (Platform.OS !== 'web') return;
    const audioContext = getContext();
    if (audioContext.state !== 'running') await audioContext.resume();
  }, [getContext]);

  useEffect(() => () => { void stop(); }, [stop]);
  return { active, error, startMicrophone, streamAudioFile, stop, muteMicrophone, connectSocket, unlockAudio, supportsMic: Platform.OS === 'web' };
}

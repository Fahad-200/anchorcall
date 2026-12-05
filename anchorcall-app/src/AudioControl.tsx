import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

type AudioEvent = { type?: string; payload?: { mimeType?: string; data?: string } };
const TARGET_RATE = 16000;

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

export function useLiveAudio(sessionId?: string, apiBase = 'http://localhost:4000') {
  const [active, setActive] = useState(false);
  const [error, setError] = useState('');
  const socket = useRef<WebSocket | null>(null);
  const context = useRef<AudioContext | null>(null);
  const micStream = useRef<MediaStream | null>(null);
  const processor = useRef<ScriptProcessorNode | null>(null);
  const micSource = useRef<MediaStreamAudioSourceNode | null>(null);
  const nextPlaybackTime = useRef(0);

  const getContext = useCallback(() => {
    if (typeof window === 'undefined' || !window.AudioContext) throw new Error('Web Audio is not available in this browser.');
    if (!context.current) context.current = new window.AudioContext();
    return context.current;
  }, []);

  const openSocket = useCallback(async () => {
    if (!sessionId) throw new Error('Start protection before connecting live audio.');
    if (socket.current?.readyState === WebSocket.OPEN) return socket.current;
    const base = new URL(apiBase);
    base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
    base.pathname = '/ws';
    base.search = new URLSearchParams({ sessionId, role: 'parent' }).toString();
    const ws = new WebSocket(base.toString());
    socket.current = ws;
    ws.onmessage = (event) => {
      try {
        const message = JSON.parse(String(event.data)) as AudioEvent;
        const data = message.payload?.data;
        if (message.type !== 'AI_AUDIO_CHUNK' || !data) return;
        const audioContext = getContext();
        const raw = atob(data);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
        const pcm = new Int16Array(bytes.buffer);
        const audio = audioContext.createBuffer(1, pcm.length, 24000);
        const channel = audio.getChannelData(0);
        for (let i = 0; i < pcm.length; i += 1) channel[i] = (pcm[i] ?? 0) / (pcm[i] < 0 ? 0x8000 : 0x7fff);
        const source = audioContext.createBufferSource();
        source.buffer = audio;
        source.connect(audioContext.destination);
        const startAt = Math.max(audioContext.currentTime, nextPlaybackTime.current);
        source.start(startAt);
        nextPlaybackTime.current = startAt + audio.duration;
      } catch (cause) { console.warn('Could not play AI audio chunk', cause); }
    };
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Audio WebSocket timed out.')), 8000);
      ws.onopen = () => { clearTimeout(timeout); resolve(); };
      ws.onerror = () => { clearTimeout(timeout); reject(new Error('Could not connect audio to the backend.')); };
    });
    return ws;
  }, [apiBase, getContext, sessionId]);

  const sendAudioBuffer = useCallback(async (buffer: AudioBuffer) => {
    const ws = await openSocket();
    const audioContext = getContext();
    const mono = averageChannels(buffer);
    const packetSamples = Math.round(buffer.sampleRate * 0.1);
    for (let offset = 0; offset < mono.length; offset += packetSamples) {
      if (ws.readyState !== WebSocket.OPEN) throw new Error('Audio connection closed during the stream.');
      const packet = mono.slice(offset, Math.min(offset + packetSamples, mono.length));
      ws.send(JSON.stringify({ type: 'AUDIO_PCM_16K', data: pcm16Base64(packet, buffer.sampleRate) }));
      await new Promise((resolve) => setTimeout(resolve, (packet.length / buffer.sampleRate) * 1000));
    }
    setActive(true);
    await audioContext.resume();
  }, [getContext, openSocket]);

  const startMicrophone = useCallback(async (): Promise<boolean> => {
    setError('');
    if (Platform.OS !== 'web') { setError('Live microphone checking is available in the laptop web build. Android can run the call scenarios and analysis.'); return false; }
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access requires HTTPS or localhost.');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
      micStream.current = stream;
      const ws = await openSocket();
      const audioContext = getContext();
      await audioContext.resume();
      const source = audioContext.createMediaStreamSource(stream);
      const node = audioContext.createScriptProcessor(4096, 1, 1);
      node.onaudioprocess = (event) => {
        event.outputBuffer.getChannelData(0).fill(0);
        if (ws.readyState !== WebSocket.OPEN) return;
        const input = event.inputBuffer.getChannelData(0);
        ws.send(JSON.stringify({ type: 'AUDIO_PCM_16K', data: pcm16Base64(input, audioContext.sampleRate) }));
      };
      source.connect(node);
      node.connect(audioContext.destination);
      micSource.current = source;
      processor.current = node;
      setActive(true);
      return true;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Microphone could not start.';
      setError(message);
      micStream.current?.getTracks().forEach((track) => track.stop());
      micStream.current = null;
      return false;
    }
  }, [getContext, openSocket]);

  const streamAudioFile = useCallback(async (url: string) => {
    setError('');
    if (Platform.OS !== 'web') { setError('Audio streaming from files is available in the web build. Android uses the scenario transcript fallback.'); return; }
    try {
      const response = await fetch(`${apiBase}${url}`);
      if (!response.ok) throw new Error(`Audio file request failed (${response.status}).`);
      const audioContext = getContext();
      await audioContext.resume();
      const buffer = await audioContext.decodeAudioData(await response.arrayBuffer());
      const player = audioContext.createBufferSource();
      player.buffer = buffer;
      player.connect(audioContext.destination);
      player.start();
      await sendAudioBuffer(buffer);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Audio scenario could not be streamed.'); }
  }, [apiBase, getContext, sendAudioBuffer]);

  const stop = useCallback(async () => {
    processor.current?.disconnect();
    micSource.current?.disconnect();
    processor.current = null;
    micSource.current = null;
    micStream.current?.getTracks().forEach((track) => track.stop());
    micStream.current = null;
    if (socket.current?.readyState === WebSocket.OPEN) {
      socket.current.send(JSON.stringify({ type: 'AUDIO_END' }));
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    socket.current?.close();
    socket.current = null;
    if (context.current && context.current.state !== 'closed') await context.current.close();
    context.current = null;
    setActive(false);
  }, []);

  useEffect(() => () => { void stop(); }, [stop]);
  return { active, error, startMicrophone, streamAudioFile, stop, supportsMic: Platform.OS === 'web' };
}

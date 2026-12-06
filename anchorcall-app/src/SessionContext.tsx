import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import NativeEventSource from 'react-native-sse';
import { API_BASE, requestJson } from './api';
import type { SessionSnapshot, UiCardEvent } from './uiTypes';

type ContextValue = {
  apiBase: string;
  session: SessionSnapshot | null;
  cards: UiCardEvent[];
  liveStatus: 'idle' | 'connecting' | 'connected' | 'reconnecting';
  setSession: (session: SessionSnapshot | null) => void;
  refresh: (id: string) => Promise<void>;
  connect: (id: string) => () => void;
  request: typeof requestJson;
};

const Context = createContext<ContextValue | null>(null);
const STORAGE_KEY = 'anchorcall.session';

function readSession(): Promise<string | null> {
  if (Platform.OS === 'web' && typeof window !== 'undefined') return Promise.resolve(window.sessionStorage.getItem(STORAGE_KEY));
  return AsyncStorage.getItem(STORAGE_KEY);
}

function writeSession(id: string | null): Promise<void> {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    if (id) window.sessionStorage.setItem(STORAGE_KEY, id);
    else window.sessionStorage.removeItem(STORAGE_KEY);
    return Promise.resolve();
  }
  return id ? AsyncStorage.setItem(STORAGE_KEY, id) : AsyncStorage.removeItem(STORAGE_KEY);
}

function mergeCards(oldCards: UiCardEvent[], incoming: UiCardEvent[]): UiCardEvent[] {
  const oldById = new Map(oldCards.map((card) => [String(card.props.cardId || card.component), card]));
  return incoming.map((card) => {
    const id = String(card.props.cardId || card.component);
    const prior = oldById.get(id);
    return prior && JSON.stringify(prior) === JSON.stringify(card) ? prior : card;
  });
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionSnapshot | null>(null);
  const [cards, setCards] = useState<UiCardEvent[]>([]);
  const [liveStatus, setLiveStatus] = useState<ContextValue['liveStatus']>('idle');
  const [storageReady, setStorageReady] = useState(false);
  const apiBase = API_BASE;

  useEffect(() => {
    let alive = true;
    const urlId = typeof globalThis.location !== 'undefined' ? new URLSearchParams(globalThis.location.search).get('sessionId') : null;
    void readSession().then((saved) => {
      const id = urlId || saved;
      if (id) return requestJson<SessionSnapshot>(`/api/sessions/${encodeURIComponent(id)}`).then((snapshot) => { if (alive) setSession(snapshot); }).catch((cause) => { console.warn('[AnchorCall] Saved session could not be restored', cause); return writeSession(null); });
      return undefined;
    }).finally(() => { if (alive) setStorageReady(true); });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!storageReady) return;
    void writeSession(session?.sessionId || null).catch(() => undefined);
  }, [session?.sessionId, storageReady]);

  const refresh = useCallback(async (id: string) => {
    const snapshot = await requestJson<SessionSnapshot>(`/api/sessions/${encodeURIComponent(id)}`);
    setSession(snapshot);
    const data = await requestJson<{ cards?: UiCardEvent[] }>(`/api/sessions/${encodeURIComponent(id)}/ui`);
    setCards(data.cards || []);
  }, []);

  const connect = useCallback((id: string) => {
    let stopped = false;
    let retryMs = 500;
    let source: any;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setLiveStatus('connecting');
    const open = () => {
      if (stopped) return;
      const url = `${apiBase}/api/sessions/${encodeURIComponent(id)}/events?ngrok-skip-browser-warning=1`;
      if (Platform.OS === 'web' && typeof globalThis.EventSource !== 'undefined') {
        source = new globalThis.EventSource(url);
        source.onopen = () => { if (!stopped) { retryMs = 500; setLiveStatus('connected'); } };
        source.onmessage = (event: MessageEvent<string>) => {
          if (stopped) return;
          try {
            const update = JSON.parse(event.data) as { session?: SessionSnapshot; cards?: UiCardEvent[] };
            if (update.session) setSession(update.session);
            if (Array.isArray(update.cards)) setCards((old) => mergeCards(old, update.cards || []));
          } catch { /* Ignore a malformed event and keep the connection alive. */ }
        };
        source.onerror = () => {
          source.close();
          if (!stopped) {
            setLiveStatus('reconnecting');
            timer = setTimeout(() => { void refresh(id).catch((cause) => console.warn('[AnchorCall] Live session refresh failed', cause)).finally(open); }, retryMs);
            retryMs = Math.min(retryMs * 2, 15000);
          }
        };
      } else {
        source = new NativeEventSource(url, { headers: { 'ngrok-skip-browser-warning': '1' }, pollingInterval: 0 });
        source.addEventListener('message', (event: any) => {
          if (stopped) return;
          try {
            const update = JSON.parse(event.data) as { session?: SessionSnapshot; cards?: UiCardEvent[] };
            if (update.session) setSession(update.session);
            if (Array.isArray(update.cards)) setCards((old) => mergeCards(old, update.cards || []));
            setLiveStatus('connected');
            retryMs = 500;
          } catch { /* Ignore malformed events. */ }
        });
        source.addEventListener('error', () => {
          source.close();
          if (!stopped) {
            setLiveStatus('reconnecting');
            timer = setTimeout(() => { void refresh(id).catch((cause) => console.warn('[AnchorCall] Live session refresh failed', cause)).finally(open); }, retryMs);
            retryMs = Math.min(retryMs * 2, 15000);
          }
        });
      }
    };
    open();
    return () => { stopped = true; if (timer) clearTimeout(timer); source?.close(); };
  }, [apiBase, refresh]);

  const value = useMemo(() => ({ apiBase, session, cards, liveStatus, setSession, refresh, connect, request: requestJson }), [apiBase, session, cards, liveStatus, refresh, connect]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSession() {
  const value = useContext(Context);
  if (!value) throw new Error('SessionProvider missing');
  return value;
}

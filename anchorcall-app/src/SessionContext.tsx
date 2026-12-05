import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import NativeEventSource from 'react-native-sse';
import type { SessionSnapshot, UiCardEvent } from './uiTypes';

type ContextValue = {
  apiBase: string;
  session: SessionSnapshot | null;
  cards: UiCardEvent[];
  setSession: (session: SessionSnapshot | null) => void;
  refresh: (id: string) => Promise<void>;
  connect: (id: string) => () => void;
  request: (path: string, method?: string, body?: unknown) => Promise<any>;
};

function mergeCards(oldCards: UiCardEvent[], incoming: UiCardEvent[]): UiCardEvent[] {
  const oldById = new Map(oldCards.map((card) => [String(card.props.cardId || card.component), card]));
  return incoming.map((card) => {
    const id = String(card.props.cardId || card.component);
    const prior = oldById.get(id);
    return prior && JSON.stringify(prior) === JSON.stringify(card) ? prior : card;
  });
}

const Context = createContext<ContextValue | null>(null);
const DEFAULT_API_BASE = typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_API_BASE || 'http://localhost:4000' : 'http://localhost:4000';

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionSnapshot | null>(null);
  const [cards, setCards] = useState<UiCardEvent[]>([]);
  const [storageReady, setStorageReady] = useState(false);
  const apiBase = DEFAULT_API_BASE.replace(/\/$/, '');

  useEffect(() => {
    const urlId = typeof globalThis.location !== 'undefined' ? new URLSearchParams(globalThis.location.search).get('sessionId') : null;
    void AsyncStorage.getItem('anchorcall.session').then((saved) => {
      const id = urlId || saved;
      if (id) void fetch(`${apiBase}/api/sessions/${encodeURIComponent(id)}`).then((response) => response.ok ? response.json() : null).then((snapshot) => { if (snapshot) setSession(snapshot); }).catch(() => undefined);
      setStorageReady(true);
    }).catch(() => setStorageReady(true));
  }, [apiBase]);

  useEffect(() => {
    if (!storageReady) return;
    void (session?.sessionId ? AsyncStorage.setItem('anchorcall.session', session.sessionId) : AsyncStorage.removeItem('anchorcall.session'));
  }, [session?.sessionId, storageReady]);

  const request = useCallback(async (path: string, method = 'GET', body?: unknown) => {
    let response: Response;
    try {
      response = await fetch(`${apiBase}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new Error('Could not connect to call protection. Check your connection and try again.');
    }
    if (!response.ok) throw new Error(response.status >= 500 ? 'Call protection is temporarily unavailable. Please try again.' : 'That action could not be completed. Check the call details and try again.');
    return response.json();
  }, [apiBase]);

  const refresh = useCallback(async (id: string) => {
    const snapshot = await request(`/api/sessions/${encodeURIComponent(id)}`) as SessionSnapshot;
    setSession(snapshot);
    const data = await request(`/api/sessions/${encodeURIComponent(id)}/ui`) as { cards?: UiCardEvent[] };
    setCards(data.cards || []);
  }, [request]);

  const connect = useCallback((id: string) => {
    let stopped = false;
    let retryMs = 500;
    let source: any;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const open = () => {
      if (stopped) return;
      const url = `${apiBase}/api/sessions/${encodeURIComponent(id)}/events`;
      if (Platform.OS === 'web' && typeof globalThis.EventSource !== 'undefined') {
        source = new globalThis.EventSource(url);
        source.onmessage = (event: MessageEvent<string>) => {
          try {
            const update = JSON.parse(event.data) as { session?: SessionSnapshot; cards?: UiCardEvent[] };
            if (update.session) setSession(update.session);
            if (Array.isArray(update.cards)) setCards((old) => mergeCards(old, update.cards || []));
          } catch { /* Ignore malformed individual SSE messages and keep the stream alive. */ }
        };
        source.onerror = () => {
          source.close();
          timer = setTimeout(open, retryMs);
          retryMs = Math.min(retryMs * 2, 15000);
        };
      } else {
        source = new NativeEventSource(url, { headers: {}, pollingInterval: 0 });
        source.addEventListener('message', (event: any) => {
          try {
            const update = JSON.parse(event.data) as { session?: SessionSnapshot; cards?: UiCardEvent[] };
            if (update.session) setSession(update.session);
            if (Array.isArray(update.cards)) setCards((old) => mergeCards(old, update.cards || []));
            retryMs = 500;
          } catch { /* Ignore malformed individual SSE messages. */ }
        });
        source.addEventListener('error', () => {
          source.close();
          timer = setTimeout(open, retryMs);
          retryMs = Math.min(retryMs * 2, 15000);
        });
      }
    };
    open();
    return () => { stopped = true; if (timer) clearTimeout(timer); source?.close(); };
  }, [apiBase]);

  const value = useMemo(() => ({ apiBase, session, cards, setSession, refresh, connect, request }), [apiBase, session, cards, refresh, connect, request]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSession() {
  const value = useContext(Context);
  if (!value) throw new Error('SessionProvider missing');
  return value;
}

const configuredBase = typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_API_BASE?.trim() : '';
export const API_BASE = (configuredBase || '').replace(/\/$/, '');

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

export class ApiError extends Error {
  constructor(public readonly status: number, message: string, public readonly payload?: unknown) {
    super(message);
    this.name = 'ApiError';
  }
}

type FetchOptions = { timeoutMs?: number; retries?: number };
const RETRYABLE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']);
const JSON_CONTENT_TYPE = /(?:application\/json|application\/[\w.-]+\+json)/i;

export async function apiFetch(path: string, init: RequestInit = {}, options: FetchOptions = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('ngrok-skip-browser-warning', '1');
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  const method = (init.method || 'GET').toUpperCase();
  const maxRetries = RETRYABLE_METHODS.has(method) ? Math.min(Math.max(options.retries ?? 1, 0), 1) : 0;
  const timeoutMs = Math.max(options.timeoutMs ?? 10000, 1);
  let lastFailure: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    let timedOut = false;
    const forwardAbort = () => controller.abort(init.signal?.reason);
    if (init.signal?.aborted) forwardAbort();
    else init.signal?.addEventListener('abort', forwardAbort, { once: true });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);

    try {
      const response = await fetch(apiUrl(path), { ...init, headers, signal: controller.signal });
      if (response.status >= 500 && attempt < maxRetries) {
        await response.body?.cancel().catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, 300));
        continue;
      }
      const bytes = await response.arrayBuffer();
      const body = [204, 205, 304].includes(response.status) ? null : bytes;
      return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
    } catch (cause) {
      lastFailure = cause;
      if (init.signal?.aborted) {
        throw new ApiError(0, 'This request was cancelled.');
      }
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        continue;
      }
      console.warn('[AnchorCall] HTTP request failed', { path, method, timedOut, cause });
      throw new ApiError(0, timedOut ? 'The connection is taking too long. Please try again.' : 'Could not connect. Check your connection and try again.');
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener('abort', forwardAbort);
    }
  }
  console.warn('[AnchorCall] HTTP retry limit reached', { path, method, cause: lastFailure });
  throw new ApiError(0, 'Could not connect. Check your connection and try again.');
}

function isJsonResponse(response: Response): boolean {
  return JSON_CONTENT_TYPE.test(response.headers.get('content-type') || '');
}

async function readJsonIfPresent(response: Response): Promise<unknown> {
  if (!isJsonResponse(response)) return undefined;
  try { return await response.json(); }
  catch (cause) {
    console.error('[AnchorCall] Invalid JSON response', { status: response.status, cause });
    return undefined;
  }
}

export async function requestJson<T = any>(path: string, method = 'GET', body?: unknown, options: FetchOptions = {}): Promise<T> {
  const response = await apiFetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body) }, options);
  if (!response.ok) {
    const payload = await readJsonIfPresent(response);
    if (response.status !== 423) console.warn('[AnchorCall] API returned a non-success response', { path, status: response.status, payload });
    const message = response.status === 423
      ? 'Payment paused for your safety.'
      : response.status >= 500
        ? 'Call protection is temporarily unavailable. Please try again.'
        : 'That action could not be completed. Please try again.';
    throw new ApiError(response.status, message, payload);
  }
  if (response.status === 204) return undefined as T;
  if (!isJsonResponse(response)) {
    console.error('[AnchorCall] Expected JSON response', { path, status: response.status, contentType: response.headers.get('content-type') });
    throw new ApiError(response.status, 'The service returned an unexpected response. Please try again.');
  }
  const payload = await readJsonIfPresent(response);
  if (payload === undefined) throw new ApiError(response.status, 'The service response could not be read. Please try again.');
  return payload as T;
}

export function getWsUrl(path: '/ws/parent' | '/ws/guardian', query?: Record<string, string>): string {
  let url: URL;
  if (API_BASE) url = new URL(API_BASE);
  else if (typeof window !== 'undefined') url = new URL(window.location.href);
  else throw new Error('Set EXPO_PUBLIC_API_BASE before opening the app on this device.');
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = path;
  url.search = new URLSearchParams(query).toString();
  return url.toString();
}

import { SYNTHETIC_FAMILY_VAULT } from '../data/familyVault';
import syntheticData from '../../data/syntheticData.json';
import Redis from 'ioredis';

export interface GuardianReplyPayload {
  sessionId: string;
  pingId: string;
  decision: 'I_AM_SAFE_SCAM' | 'IT_IS_REALLY_ME';
  guardianNote?: string;
  timestamp?: string;
}

export interface TruthPingPayload {
  sessionId: string;
  pingId: string;
  targetRelativeName: string;
  summary: string;
  expiresAt: string;
  timestamp?: string;
}

const TRUTH_PING = 'anchorcall:ch:truth_ping';
const GUARDIAN_REPLY = 'anchorcall:ch:guardian_reply';
const KEY_EXPIRED = '__keyevent@0__:expired';
const UPI_PREFIX = 'anchorcall:lock:upi:';

export class ValkeyService {
  private readonly cmd: Redis;
  private readonly sub: Redis;
  private configured = true;
  private connected = false;
  private replyHandler?: (payload: GuardianReplyPayload) => void;
  private lockExpiryHandler?: (sessionId: string) => void;

  constructor() {
    const url = process.env.VALKEY_URL || 'redis://127.0.0.1:6379';
    const options = { family: 4 as const, maxRetriesPerRequest: 1, commandTimeout: 1000, enableOfflineQueue: false, enableReadyCheck: true, retryStrategy: (n: number) => Math.min(n * 100, 1500) };
    this.cmd = new Redis(url, options);
    this.sub = this.cmd.duplicate();
    this.cmd.on('ready', () => { this.connected = true; console.log('[Valkey] Connected'); });
    this.cmd.on('close', () => { this.connected = false; });
    this.cmd.on('error', (error: Error) => console.error('[Valkey] Command error:', error.message));
    this.sub.on('ready', () => void this.subscribe());
    this.sub.on('error', (error: Error) => console.error('[Valkey] Subscriber error:', error.message));
    this.sub.on('message', (channel, raw) => {
      if (channel === GUARDIAN_REPLY) {
        try { this.replyHandler?.(JSON.parse(raw) as GuardianReplyPayload); }
        catch (error) { console.error('[Valkey] Invalid guardian reply:', error); }
      } else if (channel === KEY_EXPIRED && raw.startsWith(UPI_PREFIX)) {
        const sessionId = raw.slice(UPI_PREFIX.length);
        console.log(`[Valkey] UPI cooldown expired for ${sessionId}`);
        this.lockExpiryHandler?.(sessionId);
      }
    });
  }

  private async subscribe() {
    try { await this.sub.subscribe(TRUTH_PING, GUARDIAN_REPLY, KEY_EXPIRED); }
    catch (error) { console.error('[Valkey] Subscribe failed:', error); }
  }

  public isConfigured() { return this.configured; }
  public isConnected() { return this.connected; }
  public async pingStatus(): Promise<{ connected: boolean; latencyMs: number | null }> {
    const started = Date.now();
    let timer: NodeJS.Timeout | undefined;
    try {
      const result = await Promise.race([
        this.cmd.ping(),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Valkey ping timed out')), 750); }),
      ]);
      return { connected: result === 'PONG', latencyMs: Date.now() - started };
    } catch {
      return { connected: false, latencyMs: null };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  public async connect(onGuardianReply: (payload: GuardianReplyPayload) => void, onLockExpired?: (sessionId: string) => void) {
    this.replyHandler = onGuardianReply;
    this.lockExpiryHandler = onLockExpired;
    try {
      void this.cmd.hset('anchorcall:vault:family', { parentName: SYNTHETIC_FAMILY_VAULT.parentName, relatives: JSON.stringify(SYNTHETIC_FAMILY_VAULT.relatives), victim: JSON.stringify(syntheticData.familyVault.victim), trustedRelatives: JSON.stringify(syntheticData.familyVault.trustedRelatives), coercionLexicon: JSON.stringify(syntheticData.coercionLexicon), ncrpDossierTemplate: JSON.stringify(syntheticData.ncrpDossierTemplate) }).catch((error: Error) => console.warn('[Valkey] Vault seed skipped:', error.message));
      void this.cmd.set('anchorcall:scenarios', JSON.stringify(syntheticData.scenarios)).catch((error: Error) => console.warn('[Valkey] Scenario seed skipped:', error.message));
      console.log('[Valkey] Pub/Sub relay initialized');
    } catch (error) { console.error('[Valkey] Startup unavailable; in-memory demo continues:', error); }
  }
  public async broadcastTruthPing(payload: TruthPingPayload) {
    try { await this.cmd.publish(TRUTH_PING, JSON.stringify(payload)); } catch (error) { console.warn('[Valkey] Truth-Ping Pub/Sub unavailable; WebSocket/HTTP relay remains active:', error); }
  }
  public async getFamilyVault(): Promise<Record<string, string>> { return this.cmd.hgetall('anchorcall:vault:family'); }
  public async getSyntheticScenarios(): Promise<unknown[]> { const raw = await this.cmd.get('anchorcall:scenarios'); return raw ? JSON.parse(raw) as unknown[] : []; }
  public async saveSession(sessionId: string, state: unknown) {
    await this.cmd.set(`anchorcall:session:${sessionId}`, JSON.stringify(state), 'EX', 3600);
  }
  public async appendTelemetry(sessionId: string, entry: unknown) {
    const key = `anchorcall:telemetry:${sessionId}`;
    await this.cmd.multi().rpush(key, JSON.stringify(entry)).ltrim(key, -100, -1).expire(key, 3600).exec();
  }
  public async lockUpi(sessionId: string, reason: string, seconds = Number(process.env.L5_UPI_COOLDOWN_SECONDS || 120)) {
    await this.cmd.set(`${UPI_PREFIX}${sessionId}`, JSON.stringify({ locked: true, reason }), 'EX', seconds, 'NX');
    return { locked: true as const, ttlSeconds: seconds };
  }
  public async getUpiLockStatus(sessionId: string) {
    const key = `${UPI_PREFIX}${sessionId}`;
    let timer: NodeJS.Timeout | undefined;
    let raw: string | null;
    let ttl: number;
    try {
      [raw, ttl] = await Promise.race([
        Promise.all([this.cmd.get(key), this.cmd.ttl(key)]),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Valkey lock lookup timed out')), 750); }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (!raw || ttl <= 0) return { locked: false, remainingSeconds: 0 };
    try {
      const cached = JSON.parse(raw) as { reason?: unknown };
      return { locked: true, remainingSeconds: ttl, reason: typeof cached.reason === 'string' ? cached.reason : 'Safety cooldown active.' };
    } catch (error) {
      console.error('[Valkey] Invalid UPI lock payload; keeping the safety lock active:', error);
      return { locked: true, remainingSeconds: ttl, reason: 'Safety cooldown active.' };
    }
  }
  public async unlockUpi(sessionId: string) { await this.cmd.del(`${UPI_PREFIX}${sessionId}`); }
  public async saveDossier(sessionId: string, dossier: unknown) { await this.cmd.set(`anchorcall:dossier:${sessionId}`, JSON.stringify(dossier), 'EX', 86400); }
  public async deleteSessionData(sessionId: string) {
    await this.cmd.del(`anchorcall:session:${sessionId}`, `anchorcall:telemetry:${sessionId}`, `anchorcall:dossier:${sessionId}`, `${UPI_PREFIX}${sessionId}`);
  }
  public async close() { await Promise.all([this.cmd.quit(), this.sub.quit()]); }
}

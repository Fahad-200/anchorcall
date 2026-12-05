import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import {
  ANCHORCALL_TOOL_DECLARATIONS,
  buildMasterSystemPrompt,
} from '../prompts/systemPrompt';
import type { RelativeProfile } from '../data/familyVault';

type LiveSessionHandle = Awaited<ReturnType<GoogleGenAI['live']['connect']>>;

export interface GeminiLiveCallbacks {
  onToolCall: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
  onInputTranscript: (text: string) => void;
  onOutputTranscript: (text: string) => void;
  onAudioChunkBase64: (base64Pcm24k: string) => void;
  onInterrupted: () => void;
  onStatusChange: (connected: boolean, model: string) => void;
}

export class GeminiLiveBridge {
  private ai: GoogleGenAI | null = null;
  private session: LiveSessionHandle | null = null;
  private activeModel = 'none';
  private inputTranscriptBuffer = '';
  private outputTranscriptBuffer = '';
  private callbacks: GeminiLiveCallbacks;

  constructor(callbacks: GeminiLiveCallbacks) {
    this.callbacks = callbacks;
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (apiKey) {
      this.ai = new GoogleGenAI({
        apiKey,
        httpOptions: { apiVersion: 'v1beta' },
      });
    }
  }

  public static isApiKeyPresent(): boolean {
    return Boolean(process.env.GEMINI_API_KEY?.trim());
  }

  public async connect(parentName: string, relative: RelativeProfile): Promise<boolean> {
    if (!this.ai) {
      console.warn('[GeminiLive] GEMINI_API_KEY missing — running deterministic local pipeline fallback.');
      this.callbacks.onStatusChange(false, 'deterministic-fallback');
      return false;
    }

    const primaryModel = process.env.GEMINI_LIVE_MODEL?.trim() || 'gemini-4-live';
    const fallbackModel = process.env.GEMINI_FALLBACK_MODEL?.trim() || 'gemini-3.8-live';
    const systemPrompt = buildMasterSystemPrompt(parentName, relative);

    for (const model of [primaryModel, fallbackModel]) {
      try {
        this.session = await this.ai.live.connect({
          model,
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: {
              parts: [{ text: systemPrompt }],
            },
            tools: [{ functionDeclarations: ANCHORCALL_TOOL_DECLARATIONS }],
          },
          callbacks: {
            onopen: () => {
              this.activeModel = model;
              this.callbacks.onStatusChange(true, model);
              console.log(`[GeminiLive] Connected to ${model}`);
            },
            onmessage: (message: LiveServerMessage) => {
              void this.handleServerMessage(message);
            },
            onerror: (err: unknown) => {
              console.error(`[GeminiLive] Session error on ${model}:`, err);
            },
            onclose: () => {
              this.callbacks.onStatusChange(false, this.activeModel);
              console.log(`[GeminiLive] Session closed (${model})`);
            },
          },
        });

        this.activeModel = model;
        this.callbacks.onStatusChange(true, model);
        return true;
      } catch (err) {
        console.warn(`[GeminiLive] Failed to connect with ${model}, trying fallback if available.`, err);
      }
    }

    this.callbacks.onStatusChange(false, 'deterministic-fallback');
    return false;
  }

  private async handleServerMessage(message: LiveServerMessage): Promise<void> {
    // 1. Handle tool calls asynchronously (non-blocking)
    if (message.toolCall?.functionCalls?.length) {
      const functionResponses = [];
      for (const fc of message.toolCall.functionCalls) {
        const result = await this.callbacks.onToolCall(
          fc.name ?? 'unknown',
          (fc.args as Record<string, unknown>) ?? {}
        );
        functionResponses.push({
          id: fc.id,
          name: fc.name,
          response: { result },
        });
      }
      if (this.session) {
        this.session.sendToolResponse({ functionResponses });
      }
    }

    const sc = message.serverContent;
    if (!sc) return;

    // 2. Interruption handling
    if (sc.interrupted) {
      this.callbacks.onInterrupted();
    }

    // 3. Accumulate input audio transcription fragments
    if (sc.inputTranscription?.text) {
      this.inputTranscriptBuffer += sc.inputTranscription.text;
    }

    // 4. Accumulate output audio transcription fragments & flush user buffer
    if (sc.outputTranscription?.text) {
      if (this.inputTranscriptBuffer.trim()) {
        this.callbacks.onInputTranscript(this.inputTranscriptBuffer.trim());
        this.inputTranscriptBuffer = '';
      }
      this.outputTranscriptBuffer += sc.outputTranscription.text;
    }

    // 5. Stream native 24kHz PCM audio chunks back to parent/decoy audio player
    if (sc.modelTurn?.parts) {
      for (const part of sc.modelTurn.parts) {
        if (part.inlineData?.data) {
          this.callbacks.onAudioChunkBase64(part.inlineData.data);
        }
      }
    }

    // 6. Flush buffers on turnComplete
    if (sc.turnComplete) {
      if (this.inputTranscriptBuffer.trim()) {
        this.callbacks.onInputTranscript(this.inputTranscriptBuffer.trim());
        this.inputTranscriptBuffer = '';
      }
      if (this.outputTranscriptBuffer.trim()) {
        this.callbacks.onOutputTranscript(this.outputTranscriptBuffer.trim());
        this.outputTranscriptBuffer = '';
      }
    }
  }

  /** Stream raw 16-bit 16kHz mono PCM audio base64 chunks into Gemini Live */
  public sendPcmAudioChunk(base64Pcm16k: string): void {
    if (!this.session) return;
    this.session.sendRealtimeInput({
      audio: {
        data: base64Pcm16k,
        mimeType: 'audio/pcm;rate=16000',
      },
    });
  }

  /** Tell Gemini that the caller has stopped sending microphone audio. */
  public endPcmAudioStream(): void {
    if (!this.session) return;
    this.session.sendRealtimeInput({ audioStreamEnd: true });
  }

  /** Inject synthetic text turn or system state directive mid-session */
  public sendContextTurn(text: string, turnComplete = true): void {
    if (!this.session) return;
    this.session.sendClientContent({
      turns: [{ role: 'user', parts: [{ text }] }],
      turnComplete,
    });
  }

  /** Flip Gemini Live mid-call from Silent Guardian -> Polite AI Decoy Persona */
  public switchToDecoyMode(scamSummary: string): void {
    this.sendContextTurn(
      `[SYSTEM_MODE_SWITCH: DECOY_HANDOVER] The victim tapped "Take Over Call For Me" and is now muted and safe. You are speaking directly to the scammer. Context: ${scamSummary}. Start talking now as a polite, slightly slow elderly parent asking them to slowly repeat their exact UPI ID and location while you look for your spectacles.`,
      true
    );
  }

  public close(): void {
    if (this.session) {
      try {
        this.session.close();
      } catch {
        // Ignore close errors on already-terminated socket
      }
      this.session = null;
    }
  }
}

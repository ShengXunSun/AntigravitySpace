import { z } from 'zod';
import { DEFAULT_AGENT_MODEL } from '@antigravity-space/shared';
import type { AcpPromptAttachment } from '../acp/client.js';

export const MAX_DICTATION_AUDIO_BYTES = 6 * 1024 * 1024; // 6 MiB (~3 minutes of 16 kHz mono WAV)
export const MIN_DICTATION_AUDIO_BYTES = 64;
export const MAX_DICTATION_REQUEST_BYTES = 9 * 1024 * 1024; // JSON envelope + base64 overhead

export const ALLOWED_DICTATION_MIME_TYPES = new Set<string>([
  'audio/wav',
  'audio/wave',
  'audio/x-wav',
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/aac',
  'audio/flac',
]);

export const VoiceDictationRequestSchema = z.object({
  audioBase64: z.string().min(1),
  mimeType: z.string().trim().min(1).max(80).default('audio/wav'),
  channel: z.enum(['gemini', 'companion']).default('gemini'),
  existingDraft: z.string().max(4_000).optional(),
  recentContext: z.string().max(2_000).optional(),
  uiLanguage: z.enum(['en', 'zh']).optional(),
});
export type VoiceDictationRequest = z.infer<typeof VoiceDictationRequestSchema>;

export interface VoiceDictationResult {
  readonly ok: true;
  readonly text: string;
  readonly empty: boolean;
  readonly durationMs: number;
  readonly model: string;
}

export interface MultimodalPromptRunner {
  runSerializedBackgroundPrompt(
    promptText: string,
    opts?: {
      readonly reuseSession?: boolean;
      readonly model?: string;
      readonly thoughtLevel?: string;
      readonly disableMcp?: boolean;
      readonly systemPromptAppend?: string;
      readonly preserveTags?: boolean;
      readonly attachments?: readonly AcpPromptAttachment[];
      readonly timeoutMs?: number;
      readonly maxQueueWaitMs?: number;
      readonly onSessionCreated?: (sessionId: string) => void;
      readonly onSessionClosed?: (sessionId: string) => void;
    },
  ): Promise<{ readonly output: string; readonly sessionId: string; readonly model: string }>;
}

export function normalizeAudioMimeType(raw: string): string {
  const base = raw.split(';')[0]?.trim().toLowerCase() ?? '';
  if (base === 'audio/wave' || base === 'audio/x-wav') return 'audio/wav';
  if (base === 'audio/mp3') return 'audio/mpeg';
  return base;
}

export function buildVoiceDictationPrompt(params: {
  readonly channel: 'gemini' | 'companion';
  readonly characterName?: string;
  readonly userAddress?: string;
  readonly existingDraft?: string;
  readonly recentContext?: string;
  readonly dailySummary?: string;
}): string {
  const targetLabel =
    params.channel === 'companion'
      ? `a chat input box talking to companion character ${params.characterName?.trim() || 'Fujita Kotone'}`
      : 'a Gemini AI assistant chat input box inside AntigravitySpace';

  const contextLines: string[] = [];
  if (params.characterName?.trim()) {
    contextLines.push(`Active companion character: ${params.characterName.trim()}`);
  }
  if (params.userAddress?.trim()) {
    contextLines.push(`User address in character chat: ${params.userAddress.trim()}`);
  }
  if (params.dailySummary?.trim()) {
    contextLines.push(`Current workspace/planner terms:\n${params.dailySummary.trim().slice(0, 800)}`);
  }
  if (params.recentContext?.trim()) {
    contextLines.push(`Recent conversation context:\n${params.recentContext.trim().slice(0, 900)}`);
  }
  if (params.existingDraft?.trim()) {
    contextLines.push(`Text already typed in the input box before this recording:\n${params.existingDraft.trim().slice(0, 600)}`);
  }

  return [
    `You are a speech-to-text transcription and text organization engine for ${targetLabel}.`,
    'Listen carefully to the attached audio recording and produce clean, natural, well-punctuated text ready to insert directly into the input box.',
    'Rules:',
    '- Preserve the exact language(s) spoken by the user (English, Simplified Chinese, Japanese, or natural mixed speech). Never translate words into a different language.',
    '- Remove verbal fillers (such as "um", "uh", "erm", "like", "那个", "就是", "然后那个", "えーと", "あの"), stutters, and false starts while keeping the speaker\'s exact meaning, intent, tone, numbers, dates, and instructions.',
    '- Fix grammar lightly and organize rambling thoughts into clear, readable sentences (or short paragraphs when the speaker covers multiple points). Do not invent facts or answer the prompt.',
    '- Use the workspace and conversation context below only to spell names and project terms accurately (such as AntigravitySpace, Daily Space, Irodori-TTS, Fujita Kotone, Gakuen Idolmaster, Google Calendar, Gmail).',
    '- If there is already text in the input box, output ONLY the new dictated text to append after it (do not repeat the existing draft).',
    '- If the recording contains only silence, breathing, or background noise with no intelligible speech, output the exact token: [NO_SPEECH]',
    '- Output ONLY the final cleaned transcript text with no quotes, no preamble, no "Transcript:" label, and no markdown code fences.',
    ...(contextLines.length > 0 ? ['', 'Context for accurate spelling:', ...contextLines] : []),
  ].join('\n');
}

export function cleanDictationOutput(raw: string): string {
  let text = raw.trim();
  if (!text) return '';

  // Strip accidental markdown code fences.
  const fenced = text.match(/^```(?:text|txt|markdown)?\s*([\s\S]*?)\s*```$/i);
  if (fenced && fenced[1] !== undefined) {
    text = fenced[1].trim();
  }

  const stripOuterQuotes = (s: string): string => {
    let cur = s.trim();
    if (
      cur.length >= 2 &&
      ((cur.startsWith('"') && cur.endsWith('"')) ||
        (cur.startsWith('“') && cur.endsWith('”')) ||
        (cur.startsWith('「') && cur.endsWith('」')))
    ) {
      cur = cur.slice(1, -1).trim();
    }
    return cur;
  };

  text = stripOuterQuotes(text);
  // Strip accidental leading "Transcript:" / "转录：" label.
  text = text.replace(/^(?:transcript|cleaned transcript|output|转录|文本)\s*[:：]\s*/i, '').trim();
  text = stripOuterQuotes(text);

  if (/^\[?\s*NO_SPEECH\s*\]?$/i.test(text)) {
    return '';
  }
  return text;
}

export async function transcribeAndOrganizeAudio(params: {
  readonly request: VoiceDictationRequest;
  readonly client: MultimodalPromptRunner;
  readonly characterName?: string;
  readonly userAddress?: string;
  readonly dailySummary?: string;
  readonly model?: string;
  readonly onSessionCreated?: (sessionId: string) => void;
  readonly onSessionClosed?: (sessionId: string) => void;
}): Promise<VoiceDictationResult> {
  const mimeType = normalizeAudioMimeType(params.request.mimeType);
  if (!ALLOWED_DICTATION_MIME_TYPES.has(mimeType)) {
    throw new Error(`Unsupported audio MIME type: ${params.request.mimeType}`);
  }

  const cleanBase64 = params.request.audioBase64.replace(/\s+/g, '');
  const audioBuffer = Buffer.from(cleanBase64, 'base64');
  if (audioBuffer.byteLength < MIN_DICTATION_AUDIO_BYTES) {
    throw new Error('Recording is too short or empty.');
  }
  if (audioBuffer.byteLength > MAX_DICTATION_AUDIO_BYTES) {
    throw new Error('Recording exceeds the 6 MB limit. Please dictate a shorter clip.');
  }

  const prompt = buildVoiceDictationPrompt({
    channel: params.request.channel,
    characterName: params.characterName,
    userAddress: params.userAddress,
    existingDraft: params.request.existingDraft,
    recentContext: params.request.recentContext,
    dailySummary: params.dailySummary,
  });

  const startedAt = Date.now();
  const model = params.model?.trim() || DEFAULT_AGENT_MODEL;
  const result = await params.client.runSerializedBackgroundPrompt(prompt, {
    reuseSession: false,
    model,
    thoughtLevel: 'low',
    disableMcp: true,
    systemPromptAppend:
      'You are performing pure speech-to-text transcription and text organization. Never call tools or answer the user prompt; output only the cleaned transcript.',
    preserveTags: false,
    attachments: [
      {
        type: 'audio',
        mimeType,
        data: audioBuffer.toString('base64'),
      },
    ],
    timeoutMs: 45_000,
    maxQueueWaitMs: 5_000,
    onSessionCreated: params.onSessionCreated,
    onSessionClosed: params.onSessionClosed,
  });

  const text = cleanDictationOutput(result.output);
  return {
    ok: true,
    text,
    empty: text.length === 0,
    durationMs: Date.now() - startedAt,
    model: result.model || model,
  };
}

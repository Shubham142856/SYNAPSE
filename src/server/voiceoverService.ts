import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

export type NarratorVoiceName = 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr' | 'Puck';
export type VoiceoverProvider = 'gemini' | 'neural';

export interface SynthesizedVoiceover {
  buffer: Buffer;
  mimeType: 'audio/wav' | 'audio/mpeg';
  provider: VoiceoverProvider;
}

const VALID_VOICES = new Set<NarratorVoiceName>(['Charon', 'Kore', 'Fenrir', 'Zephyr', 'Puck']);

// Maps persona IDs to expressive human neural studio voices for built-in neural synthesis
const NEURAL_VOICE_MAP: Record<NarratorVoiceName, { shortName: string; rate: string; pitch: string }> = {
  Charon: { shortName: 'en-US-AndrewMultilingualNeural', rate: '+5%', pitch: '-1%' },
  Fenrir: { shortName: 'en-US-GuyNeural', rate: '+6%', pitch: '-2%' },
  Kore: { shortName: 'en-US-AvaMultilingualNeural', rate: '+4%', pitch: '+0%' },
  Zephyr: { shortName: 'en-GB-RyanNeural', rate: '+4%', pitch: '-1%' },
  Puck: { shortName: 'en-US-BrianMultilingualNeural', rate: '+5%', pitch: '+0%' },
};

// Module-scope dedicated v1beta client required for Gemini 3.8 TTS speechMetadata & speechConfig
let ttsAiClient: GoogleGenAI | null = null;
function getTtsClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!ttsAiClient) {
    ttsAiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return ttsAiClient;
}

// In-memory LRU-capped cache of synthesized audio buffers so scrubbing, replay & 4K export are instant
const audioCache = new Map<string, SynthesizedVoiceover>();
const MAX_CACHE_ENTRIES = 64;

export function isGeminiVoiceoverConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function getVoiceoverStatus(): {
  available: boolean;
  provider: VoiceoverProvider;
  model: string;
  label: string;
  voices: NarratorVoiceName[];
} {
  if (isGeminiVoiceoverConfigured()) {
    return {
      available: true,
      provider: 'gemini',
      model: 'gemini-3.8-flash-lite-tts',
      label: 'Gemini Studio TTS',
      voices: ['Charon', 'Kore', 'Fenrir', 'Zephyr'],
    };
  }
  return {
    available: true,
    provider: 'neural',
    model: 'neural-voice-24k',
    label: 'Neural Studio Voice',
    voices: ['Charon', 'Kore', 'Fenrir', 'Zephyr'],
  };
}

export function isValidVoiceName(val: unknown): val is NarratorVoiceName {
  return typeof val === 'string' && VALID_VOICES.has(val as NarratorVoiceName);
}

function escapeXmlForSsml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function synthesizeWithNeuralVoice(
  cleanText: string,
  voiceName: NarratorVoiceName,
): Promise<Buffer> {
  const voiceSpec = NEURAL_VOICE_MAP[voiceName] ?? NEURAL_VOICE_MAP.Charon;
  const escaped = escapeXmlForSsml(cleanText);

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const tts = new MsEdgeTTS({
      connectionTimeoutMs: 8000,
      synthesisTimeoutMs: 18000,
    });
    try {
      await tts.setMetadata(
        voiceSpec.shortName,
        OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3,
      );
      const { audioStream } = tts.toStream(escaped, {
        rate: voiceSpec.rate,
        pitch: voiceSpec.pitch,
      });

      const chunks: Buffer[] = [];
      const buf = await new Promise<Buffer>((resolve, reject) => {
        audioStream.on('data', (chunk: Buffer | Uint8Array) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        audioStream.on('end', () => resolve(Buffer.concat(chunks)));
        audioStream.on('error', (err: Error) => reject(err));
      });

      if (buf.length > 256) {
        return buf;
      }
      lastErr = new Error('Neural TTS returned empty audio stream.');
    } catch (err) {
      lastErr = err;
    } finally {
      try {
        tts.close();
      } catch {
        // Ignore close errors
      }
    }
  }

  const err = new Error(
    lastErr instanceof Error ? lastErr.message : 'Neural voiceover synthesis failed.',
  );
  (err as Error & { statusCode?: number }).statusCode = 502;
  throw err;
}

export async function synthesizeVoiceoverAudio(params: {
  text: string;
  voiceName: NarratorVoiceName;
  style?: string;
}): Promise<SynthesizedVoiceover> {
  const cleanText = params.text.trim().slice(0, 800);
  const style = (
    params.style?.trim() ||
    'Deep, confident, energetic, intelligent adult male voice, clear international English pronunciation, premium technology launch documentary narrator at 175 WPM'
  ).slice(0, 360);

  const client = getTtsClient();
  const provider: VoiceoverProvider = client ? 'gemini' : 'neural';

  const cacheKey = crypto
    .createHash('sha256')
    .update(`${provider}|${params.voiceName}|${style}|${cleanText}`)
    .digest('hex');

  const cached = audioCache.get(cacheKey);
  if (cached) return cached;

  let result: SynthesizedVoiceover;

  if (client) {
    const response = await client.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: cleanText,
              speechMetadata: {
                style,
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: params.voiceName },
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      throw new Error('TTS model returned no audio payload.');
    }

    result = {
      buffer: Buffer.from(base64Audio, 'base64'),
      mimeType: 'audio/wav',
      provider: 'gemini',
    };
  } else {
    const mp3Buffer = await synthesizeWithNeuralVoice(cleanText, params.voiceName);
    result = {
      buffer: mp3Buffer,
      mimeType: 'audio/mpeg',
      provider: 'neural',
    };
  }

  if (audioCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = audioCache.keys().next().value;
    if (firstKey) audioCache.delete(firstKey);
  }
  audioCache.set(cacheKey, result);

  return result;
}

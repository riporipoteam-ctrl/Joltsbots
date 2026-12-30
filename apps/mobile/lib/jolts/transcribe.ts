// Voice messages and voice calls hear the user through Groq's Whisper (free tier), with Google
// Gemini as a backup (same keys that answer replies). The clip arrives as base64 from the
// recording screen and only the transcribed words leave this module.
import { fetch as expoFetch } from "expo/fetch";
import { geminiApiKey, groqApiKey } from "./groq";

const GROQ_STT_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";
/** Free Groq speech models, best first. */
const STT_MODELS = ["whisper-large-v3-turbo", "whisper-large-v3"];

const EXT: Record<string, string> = {
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "audio/mp4": "m4a",
  "audio/aac": "aac",
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
};

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Decodes base64 (with or without a data: prefix) into bytes. */
function decodeBase64(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^,]*,/, "").replace(/[^A-Za-z0-9+/]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let pos = 0;
  for (const ch of clean) {
    const i = B64.indexOf(ch);
    if (i < 0) continue;
    value = (value << 6) | i;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[pos++] = (value >> bits) & 0xff;
    }
  }
  return out.subarray(0, pos);
}

/** Whether this build can hear voice messages at all. */
export function transcriptionConfigured(): boolean {
  return Boolean(groqApiKey() || geminiApiKey());
}

/** A language hint as Whisper wants it ("en-US" → "en"). */
function whisperLanguage(language?: string): string | undefined {
  const base = language?.trim().split(/[-_]/)[0]?.toLowerCase();
  return base && /^[a-z]{2,3}$/.test(base) ? base : undefined;
}

async function readText(res: Response): Promise<string> {
  const raw = (await res.json().catch(() => ({}))) as {
    text?: unknown;
    error?: { message?: string } | string;
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  if (typeof raw.text === "string") return raw.text.trim();
  const parts = raw.candidates?.[0]?.content?.parts ?? [];
  return parts.map((p) => p.text ?? "").join("").trim();
}

/** A browser has a document; the phone app does not. */
const isWeb = () => typeof document !== "undefined";

/** One file (or blob) part for the Groq upload, plus how to clean it up afterwards. */
async function clipPart(
  base64: string,
  mimeType: string,
): Promise<{ part: unknown; cleanup: () => void }> {
  const ext = EXT[mimeType] ?? "m4a";
  if (isWeb()) {
    const blob = new Blob([decodeBase64(base64) as unknown as BlobPart], { type: mimeType });
    return { part: blob, cleanup: () => undefined };
  }
  const { File, Paths } = await import("expo-file-system");
  const file = new File(Paths.cache, `jolts-hear-${Date.now()}.${ext}`);
  file.write(decodeBase64(base64));
  return {
    part: file,
    cleanup: () => {
      try {
        file.delete();
      } catch {
        // A leftover clip in the cache is harmless.
      }
    },
  };
}

/** What Groq said the clip contains; null when the key is missing or the free tier is busy. */
async function groqTranscribe(
  base64: string,
  mimeType: string,
  language: string | undefined,
  signal?: AbortSignal,
): Promise<string | null> {
  const key = groqApiKey();
  if (!key) return null;
  const ext = EXT[mimeType] ?? "m4a";
  const { part, cleanup } = await clipPart(base64, mimeType);
  try {
    for (const model of STT_MODELS) {
      const form = new FormData();
      form.append("model", model);
      form.append("response_format", "json");
      form.append("temperature", "0");
      if (language) form.append("language", language);
      if (typeof Blob !== "undefined" && part instanceof Blob) form.append("file", part, `clip.${ext}`);
      else (form as unknown as { append(name: string, value: unknown): void }).append("file", part);
      const res = await expoFetch(GROQ_STT_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}` },
        body: form,
        signal,
      });
      if (res.ok) return await readText(res);
      // A model this key cannot use: try the next one. A busy or failing service: Gemini.
      if (res.status !== 400 && res.status !== 404) return null;
    }
    return null;
  } catch {
    return null;
  } finally {
    cleanup();
  }
}

/** What Gemini heard; null when the key is missing or the request failed. */
async function geminiTranscribe(
  base64: string,
  mimeType: string,
  signal?: AbortSignal,
): Promise<string | null> {
  const key = geminiApiKey();
  if (!key) return null;
  // Gemini names the container, not the file extension.
  const geminiType = mimeType.startsWith("audio/m4a") || mimeType.startsWith("audio/x-m4a")
    ? "audio/mp4"
    : mimeType;
  try {
    const res = await expoFetch(GEMINI_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { inline_data: { mime_type: geminiType, data: base64.replace(/^data:[^,]*,/, "") } },
              {
                text: "Transcribe this spoken audio exactly as said. Reply with only the transcription and nothing else. If there is no speech, reply with nothing.",
              },
            ],
          },
        ],
        generationConfig: { maxOutputTokens: 2048, temperature: 0 },
      }),
      signal,
    });
    if (!res.ok) return null;
    const text = await readText(res);
    return text.replace(/^\s*"([\s\S]*)"\s*$/, "$1");
  } catch {
    return null;
  }
}

/** Words heard in the clip (empty when the speaker said nothing). */
export async function transcribeVoice(
  audioBase64: string,
  mimeType: string,
  language?: string,
  signal?: AbortSignal,
): Promise<string> {
  const base64 = audioBase64.replace(/^data:[^,]*,/, "").trim();
  if (!base64) return "";
  const heard = await groqTranscribe(base64, mimeType || "audio/m4a", whisperLanguage(language), signal);
  if (heard !== null) return heard;
  const backup = await geminiTranscribe(base64, mimeType || "audio/m4a", signal);
  if (backup !== null) return backup;
  throw new Error("Could not hear that. Try again.");
}

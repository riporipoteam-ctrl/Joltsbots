// Voice calls speak with Fish Audio voices instead of the phone's built-in voices.
// The key is baked in at build time from EXPO_PUBLIC_FISH_AUDIO_API_KEY and never shown.
import { fetch as expoFetch } from "expo/fetch";

const FISH_URL = "https://api.fish.audio/v1/tts";
/** "Jarvis", the top public Jarvis voice on Fish Audio (the most used one, 38k+ tasks). */
export const FISH_DEFAULT_VOICE = "14129c3e320149449d6bada6862f7338";

/** Public Fish Audio voices that work on the free S2.1 Pro model; shown in Voice settings. */
export const FISH_VOICES: { id: string; label: string }[] = [
  { id: "14129c3e320149449d6bada6862f7338", label: "Jarvis" },
  { id: "933563129e564b19a115bedd57b7406a", label: "Sarah" },
  { id: "b347db033a6549378b48d00acb0d06cd", label: "Selene" },
  { id: "9a9cf47702da476aa4629e2506d4a857", label: "Hannah" },
  { id: "e3cd384158934cc9a01029cd7d278634", label: "Laura" },
  { id: "536d3a5e000945adb7038665781a4aca", label: "Ethan" },
  { id: "bf322df2096a46f18c579d0baa36f41d", label: "Adrian" },
  { id: "c5f56a6cc2ec4fa8920cb4c5889a3fb7", label: "Slax" },
];

/** A voice picked in settings, or the default when none was. */
export function fishVoiceId(id?: string): string {
  return id && FISH_VOICES.some((voice) => voice.id === id) ? id : FISH_DEFAULT_VOICE;
}

export function fishConfigured(): boolean {
  return Boolean(process.env.EXPO_PUBLIC_FISH_AUDIO_API_KEY?.trim());
}

/** Splits a reply into sentence-sized pieces so speech starts fast. */
export function splitForSpeech(text: string): string[] {
  const clean = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_#>`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return [];
  const parts = clean.match(/[^.!?]+[.!?]*/g) ?? [clean];
  const out: string[] = [];
  let current = "";
  for (const part of parts) {
    if ((current + part).length > 280 && current) {
      out.push(current.trim());
      current = "";
    }
    current += part;
  }
  if (current.trim()) out.push(current.trim());
  return out;
}

/** Returns the MP3 response from Fish Audio for one utterance. */
export async function fishSpeak(text: string, signal?: AbortSignal, voice?: string): Promise<Response> {
  const key = process.env.EXPO_PUBLIC_FISH_AUDIO_API_KEY?.trim();
  if (!key) throw new Error("Voice isn't set up in this build.");
  const res = await expoFetch(FISH_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      model: "s2.1-pro-free",
    },
    body: JSON.stringify({
      text: text.slice(0, 2000),
      reference_id: fishVoiceId(voice),
      format: "mp3",
      latency: "balanced",
    }),
    signal,
  });
  if (!res.ok) throw new Error(res.status === 402 ? "Voice credits ran out for today." : "Could not speak that.");
  return res as unknown as Response;
}

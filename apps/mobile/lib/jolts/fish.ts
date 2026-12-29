// Voice calls speak with Fish Audio voices instead of the phone's built-in voices.
// The key is baked in at build time from EXPO_PUBLIC_FISH_AUDIO_API_KEY and never shown.
import { fetch as expoFetch } from "expo/fetch";

const FISH_URL = "https://api.fish.audio/v1/tts";
/** "Sarah", a public Fish Audio voice. */
export const FISH_DEFAULT_VOICE = "933563129e564b19a115bedd57b7406a";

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
export async function fishSpeak(text: string, signal?: AbortSignal): Promise<Response> {
  const key = process.env.EXPO_PUBLIC_FISH_AUDIO_API_KEY?.trim();
  if (!key) throw new Error("Voice isn't set up in this build.");
  const res = await expoFetch(FISH_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      model: "s3-pro-free",
    },
    body: JSON.stringify({
      text: text.slice(0, 2000),
      reference_id: FISH_DEFAULT_VOICE,
      format: "mp3",
      latency: "balanced",
    }),
    signal,
  });
  if (!res.ok) throw new Error(res.status === 402 ? "Voice credits ran out for today." : "Could not speak that.");
  return res as unknown as Response;
}

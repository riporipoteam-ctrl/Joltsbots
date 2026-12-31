import { writeFileSync, readFileSync } from "node:fs";
import { execSync } from "node:child_process";
const F = process.env.FISH_KEY || "";
const G = process.env.GROQ_KEY || "";
const M = process.env.GEMINI_KEY || "";
const out = [];
const log = (...a) => out.push(a.map(String).join(" "));
const scrub = (s) => String(s).split(F).join("***").split(G).join("***").split(M).join("***").slice(0, 600);
log("keys", JSON.stringify({ fish: F.length, groq: G.length, gem: M.length }));
async function call(name, url, init, ms) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
    return { r, ms: Date.now() - t0 };
  } catch (e) {
    const cause = e && e.cause ? (e.cause.code || e.cause.message || "") : "";
    log(name, "FETCH ERROR", (Date.now() - t0) + "ms", scrub(e.name + ": " + e.message + " cause=" + cause));
    return null;
  }
}
async function main() {
  let x = await call("fish GET", "https://api.fish.audio/", {}, 15000);
  if (x) log("fish GET", x.r.status, x.ms + "ms");
  x = await call("fish TTS", "https://api.fish.audio/v1/tts", { method: "POST", headers: { Authorization: "Bearer " + F, "Content-Type": "application/json", model: "s3-pro-free" }, body: JSON.stringify({ text: "Hello, testing voice.", reference_id: "933563129e564b19a115bedd57b7406a", format: "mp3", latency: "balanced" }) }, 60000);
  if (x) { const b = Buffer.from(await x.r.arrayBuffer()); log("fish TTS", x.r.status, x.ms + "ms", x.r.headers.get("content-type"), "bytes=" + b.length, x.r.ok ? "" : scrub(b.toString("utf8"))); }
  let wav = null;
  try { execSync("espeak-ng -w sample.wav 'Hello, this is a test of the voice. Can you hear me?'", { stdio: "pipe" }); wav = readFileSync("sample.wav"); log("sample wav bytes=" + wav.length); } catch (e) { log("espeak error", scrub(e.message)); }
  if (wav) {
    try {
      const form = new FormData();
      form.append("model", "whisper-large-v3-turbo");
      form.append("response_format", "json");
      form.append("file", new Blob([wav], { type: "audio/wav" }), "sample.wav");
      x = await call("groq STT", "https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: "Bearer " + G }, body: form }, 45000);
      if (x) log("groq STT", x.r.status, x.ms + "ms", scrub(await x.r.text()));
    } catch (e) { log("groq STT error", scrub(e.message)); }
    try {
      x = await call("gemini STT", "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + M, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ parts: [{ inline_data: { mime_type: "audio/wav", data: wav.toString("base64") } }, { text: "Transcribe this spoken audio exactly as said. Reply with only the transcription." }] }], generationConfig: { maxOutputTokens: 500, temperature: 0 } }) }, 45000);
      if (x) log("gemini STT", x.r.status, x.ms + "ms", scrub(await x.r.text()));
    } catch (e) { log("gemini STT error", scrub(e.message)); }
  }
  try {
    x = await call("gemini TTS", "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=" + M, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ parts: [{ text: "Hello, this is your jolts voice speaking." }] }], generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } } } } }) }, 45000);
    if (x) { const t = await x.r.text(); let summary = t.slice(0, 300); try { const j = JSON.parse(t); const part = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts && j.candidates[0].content.parts[0]; const d = (part && part.inlineData && part.inlineData.data) || ""; summary = JSON.stringify({ mime: part && part.inlineData && part.inlineData.mimeType, b64len: d.length, text: part && part.text }); } catch {} log("gemini TTS", x.r.status, x.ms + "ms", scrub(summary)); }
  } catch (e) { log("gemini TTS error", scrub(e.message)); }
  try {
    x = await call("groq TTS", "https://api.groq.com/openai/v1/audio/speech", { method: "POST", headers: { Authorization: "Bearer " + G, "Content-Type": "application/json" }, body: JSON.stringify({ model: "playai-tts", voice: "Aria-PlayAI", response_format: "mp3", input: "Hello, this is your jolts voice speaking." }) }, 45000);
    if (x) { const b = Buffer.from(await x.r.arrayBuffer()); log("groq TTS", x.r.status, x.ms + "ms", x.r.headers.get("content-type"), "bytes=" + b.length, x.r.ok ? "" : scrub(b.toString("utf8"))); }
  } catch (e) { log("groq TTS error", scrub(e.message)); }
  writeFileSync("voice_probe.txt", out.join("\n"));
  console.log(out.join("\n"));
}
main();

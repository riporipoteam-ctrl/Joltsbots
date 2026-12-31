import { writeFileSync } from "node:fs";
const F = process.env.FISH_KEY || "";
const G = process.env.GROQ_KEY || "";
const M = process.env.GEMINI_KEY || "";
const out = [];
const log = (...a) => out.push(a.join(" "));
const scrub = (s) => String(s).split(F).join("***").split(G).join("***").split(M).join("***").slice(0, 500);
log("keys", JSON.stringify({ fish: !!F, fishLen: F.length, groq: !!G, groqLen: G.length, gem: !!M, gemLen: M.length }));
async function main() {
  try {
    const r = await fetch("https://api.fish.audio/v1/tts", { method: "POST", signal: AbortSignal.timeout(20000), headers: { Authorization: "Bearer " + F, "Content-Type": "application/json", model: "s3-pro-free" }, body: JSON.stringify({ text: "Hello, testing voice.", reference_id: "933563129e564b19a115bedd57b7406a", format: "mp3", latency: "balanced" }) });
    const b = Buffer.from(await r.arrayBuffer());
    log("fish tts", r.status, r.headers.get("content-type"), "bytes=" + b.length, r.ok ? "" : scrub(b.toString("utf8")));
    if (r.ok) {
      try {
        const form = new FormData();
        form.append("model", "whisper-large-v3-turbo");
        form.append("response_format", "json");
        form.append("temperature", "0");
        form.append("file", new Blob([b], { type: "audio/mpeg" }), "clip.mp3");
        const g = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", signal: AbortSignal.timeout(30000), headers: { Authorization: "Bearer " + G }, body: form });
        log("groq stt", g.status, scrub(await g.text()));
      } catch (e) { log("groq error", scrub(e.name + ": " + e.message)); }
      try {
        const ge = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + M, { method: "POST", signal: AbortSignal.timeout(30000), headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ parts: [{ inline_data: { mime_type: "audio/mpeg", data: b.toString("base64") } }, { text: "Transcribe this spoken audio exactly as said. Reply with only the transcription." }] }], generationConfig: { maxOutputTokens: 500, temperature: 0 } }) });
        log("gemini stt", ge.status, scrub(await ge.text()));
      } catch (e) { log("gemini error", scrub(e.name + ": " + e.message)); }
    }
  } catch (e) { log("ERROR", scrub(e.name + ": " + e.message)); }
  writeFileSync("voice_probe.txt", out.join("\n"));
  console.log(out.join("\n"));
}
main();

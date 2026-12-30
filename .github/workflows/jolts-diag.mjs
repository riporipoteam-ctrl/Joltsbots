// Proves the AI/voice/update endpoints the app calls work with the real keys. Prints only status codes and short bodies.
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
const G = process.env.GROQ_KEY || "", M = process.env.GEMINI_KEY || "", F = process.env.FISH_KEY || "";
const scrub = (s) => [G, M, F].filter(Boolean).reduce((a, k) => a.split(k).join("***"), String(s)).replace(/\s+/g, " ").slice(0, 400);
const log = (name, ...a) => console.log(`[${name}]`, ...a.map(scrub));
console.log("keys present:", { groq: !!G, gemini: !!M, fish: !!F, groqLen: G.length, geminiLen: M.length, fishLen: F.length });
// 16x16 solid red PNG
function png() {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (~c) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(64, 0); ihdr.writeUInt32BE(64, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.concat(Array.from({ length: 64 }, () => Buffer.concat([Buffer.from([0]), Buffer.from(Array(64).fill([255, 0, 0]).flat())])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const img = `data:image/png;base64,${png().toString("base64")}`;
async function chat(name, url, key, body) {
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
    const t = await r.text();
    if (body.stream) {
      const lines = t.split("\n").filter((l) => l.startsWith("data:"));
      let text = ""; for (const l of lines) { try { const j = JSON.parse(l.slice(5)); text += j.choices?.[0]?.delta?.content ?? ""; if (j.x_groq?.error) text += " ERR:" + JSON.stringify(j.x_groq.error); } catch {} }
      log(name, r.status, `lines=${lines.length}`, `text=${text.slice(0, 200)}`, r.ok ? "" : t);
    } else {
      let j = {}; try { j = JSON.parse(t); } catch {}
      log(name, r.status, r.ok ? `text=${(j.choices?.[0]?.message?.content ?? "").slice(0, 200)}` : t);
    }
  } catch (e) { log(name, "FETCH ERROR", e.message); }
}
const GROQ = "https://api.groq.com/openai/v1/chat/completions";
const GEM = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const hi = [{ role: "user", content: "Say hello in 5 words." }];
const vis = [{ role: "user", content: [{ type: "text", text: "What single color is this image? One word." }, { type: "image_url", image_url: { url: img } }] }];
await chat("groq S1 gpt-oss-20b low plain", GROQ, G, { model: "openai/gpt-oss-20b", messages: hi, stream: true, max_completion_tokens: 1500, reasoning_effort: "low" });
await chat("groq gpt-oss-120b low", GROQ, G, { model: "openai/gpt-oss-120b", messages: hi, stream: true, max_completion_tokens: 1500, reasoning_effort: "low" });
await chat("groq qwen3.8-27b stream", GROQ, G, { model: "qwen/qwen3.8-27b", messages: hi, stream: true, max_completion_tokens: 1500, reasoning_effort: "default" });
await chat("groq vision qwen3.8-27b 64px", GROQ, G, { model: "qwen/qwen3.8-27b", messages: vis, stream: true, max_completion_tokens: 800 });
await chat("groq S1 web", GROQ, G, { model: "openai/gpt-oss-20b", messages: [{ role: "user", content: "Weather in Sarajevo now? One line." }], stream: true, max_completion_tokens: 1500, reasoning_effort: "low", tools: [{ type: "browser_search" }] });
const voices = { Sarah: "933563129e564b19a115bedd57b7406a", Selene: "b347db033a6549378b48d00acb0d06cd", Hannah: "9a9cf47702da476aa4629e2506d4a857", Laura: "e3cd384158934cc9a01029cd7d278634", Ethan: "536d3a5e000945adb7038665781a4aca", Adrian: "bf322df2096a46f18c579d0baa36f41d", Slax: "c5f56a6cc2ec4fa8920cb4c5889a3fb7", Jarvis: "14129c3e320149449d6bada6862f7338" };
for (const [name, id] of Object.entries(voices)) {
  try {
    const r = await fetch("https://api.fish.audio/v1/tts", { method: "POST", headers: { Authorization: `Bearer ${F}`, "Content-Type": "application/json", model: "s3-pro-free" }, body: JSON.stringify({ text: "Hello, I am your jolts voice.", reference_id: id, format: "mp3", latency: "balanced" }) });
    const b = Buffer.from(await r.arrayBuffer());
    log(`fish voice ${name}`, r.status, r.headers.get("content-type"), `bytes=${b.length}`, r.ok ? "" : b.toString("utf8"));
  } catch (e) { log(`fish voice ${name}`, e.message); }
}
// Voice hearing: Fish speaks a clip, then Groq Whisper and Gemini read it back.
try {
  const tts = await fetch("https://api.fish.audio/v1/tts", { method: "POST", headers: { Authorization: `Bearer ${F}`, "Content-Type": "application/json", model: "s3-pro-free" }, body: JSON.stringify({ text: "Hello, this is a test of the jolts voice.", reference_id: "933563129e564b19a115bedd57b7406a", format: "mp3", latency: "balanced" }) });
  const mp3 = Buffer.from(await tts.arrayBuffer());
  log("stt sample tts", tts.status, tts.headers.get("content-type"), `bytes=${mp3.length}`);
  if (tts.ok) {
    for (const model of ["whisper-large-v3-turbo", "whisper-large-v3"]) {
      const form = new FormData();
      form.append("model", model);
      form.append("response_format", "json");
      form.append("temperature", "0");
      form.append("language", "en");
      form.append("file", new Blob([mp3], { type: "audio/mpeg" }), "clip.mp3");
      const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${G}` }, body: form });
      log(`groq stt ${model}`, r.status, r.ok ? (await r.text()).slice(0, 200) : (await r.text()).slice(0, 300));
    }
    const g = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${M}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ parts: [{ inline_data: { mime_type: "audio/mpeg", data: mp3.toString("base64") } }, { text: "Transcribe this spoken audio exactly as said. Reply with only the transcription." }] }], generationConfig: { maxOutputTokens: 500, temperature: 0 } }) });
    const gt = await g.text();
    let gtext = ""; try { gtext = JSON.parse(gt).candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join(""); } catch {}
    log("gemini stt", g.status, g.ok ? gtext.slice(0, 200) : gt.slice(0, 300));
  }
} catch (e) { log("stt", "ERROR", e.message); }

// Update host, as expo-updates sees it
for (const p of ["ios", "android"]) {
  try {
    const r = await fetch(`https://raw.githubusercontent.com/riporipoteam-ctrl/Joltsbots/jolts-updates/${p}/manifest.json`, { headers: { "expo-platform": p, "expo-runtime-version": "jolts-3", "expo-protocol-version": "1", accept: "multipart/mixed,application/expo+json,application/json" } });
    const t = await r.text(); const j = JSON.parse(t);
    log(`update ${p}`, r.status, r.headers.get("content-type"), `proto-header=${r.headers.get("expo-protocol-version")}`, `runtime=${j.runtimeVersion} created=${j.createdAt} assets=${j.assets.length}`);
    const b = await fetch(j.launchAsset.url); const bytes = Buffer.from(await b.arrayBuffer());
    const h = createHash("sha256").update(bytes).digest("base64url");
    log(`update ${p} bundle`, b.status, `hashOk=${h === j.launchAsset.hash}`, `size=${bytes.length}`, `version=${(bytes.toString("utf8").match(/JOLTS_JS_VERSION[^"]*"([0-9.]+)"/) ?? bytes.toString("utf8").match(/"(1\.0\.\d+)"/) ?? [])[1]}`);
    let bad = 0; for (const a of j.assets.slice(0, 5)) { const ar = await fetch(a.url); const ab = Buffer.from(await ar.arrayBuffer()); if (createHash("sha256").update(ab).digest("base64url") !== a.hash) bad++; }
    log(`update ${p} assets sample`, `bad=${bad}`);
  } catch (e) { log(`update ${p}`, e.message); }
}

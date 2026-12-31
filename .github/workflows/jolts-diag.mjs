import { writeFileSync } from "node:fs";
const F = process.env.FISH_KEY || "";
const G = process.env.GROQ_KEY || "";
const out = [];
const log = (...a) => out.push(a.map(String).join(" "));
const scrub = (s) => String(s).split(F).join("***").slice(0, 300);
async function attempt(name, url, init, ms = 45000) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
    const b = Buffer.from(await r.arrayBuffer());
    log(name, r.status, (Date.now() - t0) + "ms", r.headers.get("content-type"), "bytes=" + b.length, r.ok ? "" : scrub(b.toString("utf8")));
    return { status: r.status, ok: r.ok, buf: b };
  } catch (e) {
    const cause = e && e.cause ? (e.cause.code || e.cause.message || "") : "";
    log(name, "ERR", (Date.now() - t0) + "ms", scrub(e.name + " " + (e.message || "") + " " + cause));
    return null;
  }
}
const base = { text: "Hello, testing the free Fish voice.", reference_id: "933563129e564b19a115bedd57b7406a", format: "mp3", latency: "balanced" };
const fish = (tag, headerModel, bodyTag, b, ms) => attempt("fish-" + tag + "-" + bodyTag, "https://api.fish.audio/v1/tts", { method: "POST", headers: { Authorization: "Bearer " + F, "Content-Type": "application/json", model: headerModel }, body: JSON.stringify(b) }, ms || 60000);

const a = await fish("s21profree", "s2.1-pro-free", "mp3-balanced", base, 60000);
const b = await fish("s21profree", "s2.1-pro-free", "wav-normal", { ...base, format: "wav", latency: "normal" }, 60000);

const voices = [["Sarah", "933563129e564b19a115bedd57b7406a"], ["Selene", "b347db033a6549378b48d00acb0d06cd"], ["Hannah", "9a9cf47702da476aa4629e2506d4a857"], ["Laura", "e3cd384158934cc9a01029cd7d278634"], ["Ethan", "536d3a5e000945adb7038665781a4aca"], ["Adrian", "bf322df2096a46f18c579d0baa36f41d"], ["Slax", "c5f56a6cc2ec4fa8920cb4c5889a3fb7"], ["Jarvis", "14129c3e320149449d6bada6862f7338"]];
for (const [label, id] of voices) {
  await fish("s21profree-voice", "s2.1-pro-free", label, { ...base, reference_id: id }, 60000);
  await new Promise((r) => setTimeout(r, 1500));
}

if (a && a.ok && a.buf.length > 1000 && G) {
  try {
    const form = new FormData();
    form.append("model", "whisper-large-v3-turbo");
    form.append("file", new Blob([a.buf], { type: "audio/mpeg" }), "probe.mp3");
    const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: "Bearer " + G }, body: form, signal: AbortSignal.timeout(45000) });
    const txt = await r.text();
    log("groq-stt-roundtrip", r.status, scrub(txt));
  } catch (e) {
    log("groq-stt-roundtrip ERR", scrub(e.name + " " + (e.message || "")));
  }
}
writeFileSync("voice_probe.txt", out.join("\n"));
console.log(out.join("\n"));

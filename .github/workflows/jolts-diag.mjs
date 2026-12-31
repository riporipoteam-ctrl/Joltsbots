import { writeFileSync } from "node:fs";
const F = process.env.FISH_KEY || "";
const out = [];
const log = (...a) => out.push(a.map(String).join(" "));
const scrub = (s) => String(s).split(F).join("***").slice(0, 200);
async function attempt(name, url, init, ms = 15000) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(ms) });
    const b = Buffer.from(await r.arrayBuffer());
    log(name, r.status, (Date.now() - t0) + "ms", r.headers.get("content-type"), "bytes=" + b.length, r.ok ? "" : scrub(b.toString("utf8")));
  } catch (e) {
    const cause = e && e.cause ? (e.cause.code || e.cause.message || "") : "";
    log(name, "ERR", (Date.now() - t0) + "ms", scrub(e.name + " " + (e.message || "") + " " + cause));
  }
}
const base = { text: "Hello, testing voice.", reference_id: "933563129e564b19a115bedd57b7406a", format: "mp3", latency: "balanced" };
const fish = (tag, h, bodyTag, b, ms) => attempt("fish-" + tag + "-" + bodyTag, "https://api.fish.audio/v1/tts", { method: "POST", headers: { Authorization: "Bearer " + F, "Content-Type": "application/json", ...h }, body: JSON.stringify(b) }, ms || 15000);
await Promise.all([
  fish("model-s3profree", { model: "s3-pro-free" }, "balanced", base, 25000),
  fish("nomodel", {}, "balanced", base),
  fish("model-s1", { model: "s1" }, "balanced", base),
  fish("model-s2pro", { model: "s2-pro" }, "balanced", base),
  fish("model-speech16", { model: "speech-1.6" }, "balanced", base),
  fish("model-s3profree", { model: "s3-pro-free" }, "wav", { ...base, format: "wav", latency: "normal" }),
  attempt("streamelements", "https://api.streamelements.com/kappa/v2/speech?voice=Brian&text=" + encodeURIComponent("Hello this is a test of the voice"), {}),
  attempt("google-tts", "https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en&q=" + encodeURIComponent("Hello this is a test of the voice"), {}),
]);
writeFileSync("voice_probe.txt", out.join("\n"));
console.log(out.join("\n"));

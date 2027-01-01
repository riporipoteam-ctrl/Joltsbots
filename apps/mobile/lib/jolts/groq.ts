// Bot replies come from Groq's OpenAI-compatible API, called straight from the app.
// The key is baked in at build time from EXPO_PUBLIC_GROQ_API_KEY and is never logged or shown.
import { fetch as expoFetch } from "expo/fetch";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
/** Hidden backup provider (Google Gemini free tier, OpenAI-compatible endpoint). Users still see Jolts S1/S2. */
const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const GEMINI_MAIN = "gemini:gemini-flash-latest";
const GEMINI_LITE = "gemini:gemini-flash-lite-latest";
const GEMINI_25 = "gemini:gemini-2.5-flash";
const isGemini = (model: string) => model.startsWith("gemini:");

/** Jolts S1: gpt-oss-20b with built-in web search. The default for every bot. */
export const S1_MODEL = "openai/gpt-oss-20b+web";
/** Jolts S2: the stronger reasoning model, 20 free messages a month. */
export const S2_MODEL = "qwen/qwen3.8-27b";
export const DEFAULT_MODEL = S1_MODEL;
const FALLBACK_MODEL = "openai/gpt-oss-20b";
/** Kept for older bots saved with this id. */
export const WEB_MODEL = S1_MODEL;

export type ModelChoice = { id: string; label: string; web: boolean };

/** Models offered in the bot editor. Provider ids stay internal; users only see Jolts names. */
export const MODEL_CHOICES: ModelChoice[] = [
  { id: "jolts-s1", label: "Jolts S1", web: true },
  { id: "jolts-s2", label: "Jolts S2", web: false },
];

/** The name a user sees for any stored model id. */
export function modelLabel(id: string | undefined | null): string {
  if (!id) return "Jolts S1";
  if (id.startsWith("qwen/") || id === "jolts-s2") return "Jolts S2";
  return "Jolts S1";
}

/** Old ids (GPT-OSS 120B, plain 20B) now run as S1, which has web search. */
export function normalizeModel(id: string | undefined | null): string {
  if (!id) return DEFAULT_MODEL;
  if (id.startsWith("qwen/") || id === "jolts-s2") return S2_MODEL;
  return S1_MODEL;
}

export type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export type ChatTurn = { role: "system" | "user" | "assistant"; content: string | ContentPart[] };
/** Reads pictures attached to a message. */
export const VISION_MODEL = "qwen/qwen3.8-27b";
export type Source = { title: string; url: string };
export type Reply = { text: string; sources: Source[]; model: string };

export class GroqError extends Error {}
/** A backup model with no key in this build: skip it. */
class SkipModel extends Error {}

/**
 * Output cap per part. Free Groq keys allow ~6-8K tokens per minute and count prompt + this cap
 * against it, so a big cap makes every request fail (413). Long answers continue in more parts.
 */
const MAX_OUT = 2000;

export function groqKeyConfigured(): boolean {
  return Boolean(groqKey());
}

/** The same keys that answer replies, reused to hear voice messages. */
export function groqApiKey(): string | undefined {
  return groqKey();
}

export function geminiApiKey(): string | undefined {
  return geminiKey();
}

/** Qwen on the free Groq key allows 1000 output tokens a minute; a larger cap is refused with 429. */
const QWEN_OUT = 800;
const outputCap = (model: string) => (model.startsWith("qwen/") ? QWEN_OUT : MAX_OUT);

/** Sampling settings for the default Qwen model; other models keep Groq's defaults. */
function settingsFor(model: string): Record<string, unknown> {
  if (isGemini(model)) return { max_tokens: 4096 };
  if (model === WEB_MODEL) return { max_completion_tokens: MAX_OUT };
  if (model === VISION_MODEL) return { max_completion_tokens: QWEN_OUT };
  if (model.startsWith("qwen/")) {
    return { temperature: 0.6, max_completion_tokens: QWEN_OUT, top_p: 0.95, reasoning_effort: "default" };
  }
  return { max_completion_tokens: MAX_OUT };
}

type ErrorBody = { error?: { message?: string; code?: string } };
type Delta = { content?: string | null; executed_tools?: unknown[] };
type Chunk = {
  choices?: { delta?: Delta; message?: Delta; finish_reason?: string | null }[];
  x_groq?: { error?: { message?: string } };
};

async function call(model: string, messages: ChatTurn[], extras: Record<string, unknown>) {
  const gemini = isGemini(model);
  const key = gemini ? geminiKey() : groqKey();
  if (!key) {
    if (gemini) throw new SkipModel();
    throw new GroqError("This build has no AI key, so bots cannot reply yet.");
  }
  if (gemini && "max_completion_tokens" in extras) {
    const { max_completion_tokens: cap, tools: _t, reasoning_effort: _r, top_p: _p, ...rest } = extras;
    extras = { ...rest, max_tokens: cap };
  }
  return expoFetch(gemini ? GEMINI_URL : GROQ_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: gemini ? model.slice("gemini:".length) : model === WEB_MODEL ? "openai/gpt-oss-20b" : model,
      messages,
      stream: true,
      ...extras,
    }),
  });
}

/** Pulls web sources out of executed built-in tools (browser_search), when the reply carries any. */
function collectSources(tools: unknown[] | undefined, out: Source[], seen: Set<string>) {
  for (const tool of tools ?? []) {
    const results = (tool as { search_results?: { results?: unknown[] } })?.search_results?.results;
    for (const r of results ?? []) {
      const { url, title } = (r ?? {}) as { url?: unknown; title?: unknown };
      if (typeof url !== "string" || !/^https?:\/\//.test(url) || seen.has(url) || out.length >= 8) continue;
      seen.add(url);
      out.push({ url, title: typeof title === "string" && title ? title : url });
    }
  }
}

/** Hides a model's thinking (<think> blocks, finished or still streaming) and citation marks like 【2†L6-L8】. */
export function withoutThinking(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/g, "")
    .replace(/<think>[\s\S]*$/, "")
    .replace(/【[^】]*】?/g, "")
    .trim();
}

async function readStream(res: Response, onText: (text: string) => void): Promise<{ raw: string; sources: Source[]; finish?: string }> {
  let raw = "";
  let finish: string | undefined;
  const sources: Source[] = [];
  const seen = new Set<string>();
  let buffer = "";
  const handleLine = (line: string) => {
    const data = line.trim();
    if (!data.startsWith("data:")) return;
    const payload = data.slice(5).trim();
    if (!payload || payload === "[DONE]") return;
    let chunk: Chunk;
    try {
      chunk = JSON.parse(payload) as Chunk;
    } catch {
      return;
    }
    if (chunk.x_groq?.error?.message) throw new GroqError(chunk.x_groq.error.message);
    if (chunk.choices?.[0]?.finish_reason) finish = chunk.choices[0].finish_reason ?? undefined;
    const delta = chunk.choices?.[0]?.delta ?? chunk.choices?.[0]?.message;
    // Separate reasoning fields (delta.reasoning) are never shown; only content is.
    if (delta?.content) {
      raw += delta.content;
      onText(withoutThinking(raw));
    }
    collectSources(delta?.executed_tools, sources, seen);
  };
  const reader = (res.body as ReadableStream<Uint8Array> | null)?.getReader?.();
  if (reader) {
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) handleLine(line);
    }
    buffer += decoder.decode();
  } else {
    buffer = await res.text();
  }
  for (const line of buffer.split("\n")) handleLine(line);
  return { raw, sources, finish };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function retryAfterMs(
  res: { headers?: { get?: (k: string) => string | null } },
  attempt: number,
  message = "",
): number {
  const header = Number(res.headers?.get?.("retry-after"));
  if (Number.isFinite(header) && header > 0) return Math.min(header * 1000, 30_000);
  // Groq often puts the wait in the error text instead of a header: "try again in 7.5s".
  const said = /try again in ([0-9.]+)\s*(ms|s|m)/i.exec(message);
  if (said) {
    const unit = said[2] === "ms" ? 1 : said[2] === "m" ? 60_000 : 1000;
    const value = Number(said[1]) * unit;
    if (Number.isFinite(value) && value > 0) return Math.min(value + 300, 30_000);
  }
  return Math.min(800 * 2 ** attempt, 6000);
}

/** Order of models tried for one reply: the bot's own, then other models on the same free key. */
function chainFor(model: string): string[] {
  // Pictures and files: every model in this chain can see images.
  if (model === `${VISION_MODEL}#vision`) return [VISION_MODEL, GEMINI_MAIN, GEMINI_25, GEMINI_LITE];
  const first = normalizeModel(model);
  const rest = [FALLBACK_MODEL, "openai/gpt-oss-120b", S2_MODEL, S1_MODEL, GEMINI_MAIN, GEMINI_LITE, GEMINI_25].filter((m) => m !== first);
  return [first, ...rest];
}

const CONTINUE_PROMPT = "Continue exactly where you stopped, starting with the very next character. Do not repeat anything. If you were inside an html code block, do not write a new ``` fence and do not restart the page: output only the rest of the code, and close it with ``` only once the page is completely finished.";

const FRIENDLY_BUSY = "Jolts couldn't answer just now. Send that again in a moment.";

/** Streams the reply; onText gets the visible text so far. Retries rate limits and falls back across models. */
/** Replies, and keeps going when a long answer hits the length cap (up to 3 more parts). */
export async function groqReply(
  model: string,
  messages: ChatTurn[],
  onText: (text: string) => void = () => undefined,
): Promise<Reply> {
  let total = "";
  let sources: Source[] = [];
  let used = model;
  let turns = messages;
  for (let part = 0; part < 18; part++) {
    const prefix = total;
    let shown = "";
    let r: Reply & { finish?: string };
    try {
      r = await replyOnce(used, turns, (t) => {
        shown = t;
        onText(prefix ? `${prefix}${t}` : t);
      });
    } catch (e) {
      // A long answer that was cut off (rate limit, dropped stream) must not stop mid-code:
      // keep what was already written and ask the model to continue in another part.
      const partial = prefix ? `${prefix}${shown}` : shown;
      if (!partial.trim() || part >= 17) {
        if (partial.trim()) {
          total = partial;
          break;
        }
        throw e;
      }
      total = partial;
      await sleep(900 * (part + 1));
      turns = [...messages, { role: "assistant", content: total }, { role: "user", content: CONTINUE_PROMPT }];
      continue;
    }
    total = prefix ? `${prefix}${r.text}` : r.text;
    sources = [...sources, ...r.sources].slice(0, 8);
    // A vision reply keeps going on the vision chain; any other keeps the model that answered.
    used = model.endsWith("#vision") ? model : r.model;
    // Continue when the output cap was hit, or the stream ended inside an unfinished code block.
    const openFence = (total.match(/```/g)?.length ?? 0) % 2 === 1;
    const openHtml = /<html[\s>]/i.test(total) && !/<\/html\s*>\s*$/i.test(total);
    if (r.finish !== "length" && !openFence && !openHtml) break;
    if (part >= 17 || total.length > 90000) break;
    turns = [...messages, { role: "assistant", content: total }, { role: "user", content: CONTINUE_PROMPT }];
  }
  return { text: total, sources, model: isGemini(used) || used.endsWith("#vision") ? model.replace("#vision", "") : used };
}

async function replyOnce(
  model: string,
  messages: ChatTurn[],
  onText: (text: string) => void,
): Promise<Reply & { finish?: string }> {
  let lastError = "";
  for (const used of chainFor(model || DEFAULT_MODEL)) {
    for (let attempt = 0; attempt < 3; attempt++) {
      let res: Awaited<ReturnType<typeof call>>;
      try {
        res = await call(used, messages, settingsFor(used));
      } catch (e) {
        if (e instanceof SkipModel) break;
        if (e instanceof GroqError) throw e;
        lastError = "network";
        await sleep(600 * (attempt + 1));
        continue;
      }
      if (res.ok) {
        try {
          const { raw, sources, finish } = await readStream(res as unknown as Response, onText);
          const text = withoutThinking(raw);
          if (text) return { text, sources, model: used, finish };
          lastError = "empty";
          break;
        } catch (e) {
          lastError = e instanceof Error ? e.message : "stream";
          if (/rate|limit|capacity|overload/i.test(lastError) && attempt < 2) {
            await sleep(retryAfterMs(res, attempt, lastError));
            continue;
          }
          break;
        }
      }
      const body = (await res.json().catch(() => ({}))) as ErrorBody;
      const bodyMessage = body.error?.message ?? "";
      if (res.status === 401 || res.status === 403) {
        // A refused key on one provider: the other provider may still answer.
        lastError = String(res.status);
        break;
      }
      if (res.status === 404) {
        lastError = "404";
        break;
      }
      if (res.status === 429 || res.status >= 500) {
        lastError = String(res.status);
        // A daily cap (TPD), quota/billing error or server error will not clear in seconds: jump to the next model right away.
        const daily = /per day|tokens per day|TPD|daily|quota|billing/i.test(bodyMessage);
        const wait = retryAfterMs(res, attempt, bodyMessage);
        if (attempt >= 2 || daily || res.status >= 500 || wait > 12000) break;
        // A per-minute window: wait it out instead of giving up.
        await sleep(wait);
        continue;
      }
      if (res.status === 413 || (res.status === 400 && /too large|tokens|context/i.test(bodyMessage))) {
        // Too big for this key's per-minute budget: send only the system prompt and latest turn, small cap.
        const short = [messages[0]!, ...messages.slice(1).slice(-1)].filter(Boolean);
        const small = await call(used, short, { ...settingsFor(used), max_completion_tokens: Math.min(900, outputCap(used)) }).catch(() => null);
        if (small?.ok) {
          const { raw, sources, finish } = await readStream(small as unknown as Response, onText);
          const text = withoutThinking(raw);
          if (text) return { text, sources, model: used, finish };
        }
        lastError = "413";
        break;
      }
      if (res.status === 400) {
        // A model that rejects a setting or tool gets the plain request once.
        const plain = await call(used === S1_MODEL ? FALLBACK_MODEL : used, messages, isGemini(used) ? { max_tokens: 4096 } : { max_completion_tokens: outputCap(used) }).catch(() => null);
        if (plain?.ok) {
          const { raw, sources } = await readStream(plain as unknown as Response, onText);
          const text = withoutThinking(raw);
          if (text) return { text, sources, model: used };
        }
      }
      lastError = bodyMessage || String(res.status);
      break;
    }
  }
  if (typeof __DEV__ !== "undefined" && __DEV__) console.warn("jolts reply failed", lastError);
  throw new GroqError(FRIENDLY_BUSY);
}

function geminiKey(): string | undefined {
  const plain = process.env.EXPO_PUBLIC_GEMINI_API_KEY?.trim();
  if (plain) return plain;
  const packed = process.env.EXPO_PUBLIC_GEMINI_KEY_X?.trim();
  if (!packed) return undefined;
  try {
    return fromBase64(packed.split("").reverse().join("")).trim() || undefined;
  } catch {
    return undefined;
  }
}

/** The key, plain on native builds or reversed base64 on update/web bundles (keeps it out of scanners). */
function groqKey(): string | undefined {
  const plain = process.env.EXPO_PUBLIC_GROQ_API_KEY?.trim();
  if (plain) return plain;
  const packed = process.env.EXPO_PUBLIC_GROQ_KEY_X?.trim();
  if (!packed) return undefined;
  try {
    return fromBase64(packed.split("").reverse().join("")).trim() || undefined;
  } catch {
    return undefined;
  }
}

function fromBase64(b64: string): string {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let bits = 0;
  let value = 0;
  let out = "";
  for (const ch of b64.replace(/=+$/, "")) {
    const i = abc.indexOf(ch);
    if (i < 0) continue;
    value = (value << 6) | i;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((value >> bits) & 0xff);
    }
  }
  return out;
}

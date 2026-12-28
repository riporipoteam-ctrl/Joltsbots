// Bot replies come from Groq's OpenAI-compatible API, called straight from the app.
// The key is baked in at build time from EXPO_PUBLIC_GROQ_API_KEY and is never logged or shown.
import { fetch as expoFetch } from "expo/fetch";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

export const DEFAULT_MODEL = "qwen/qwen3.8-27b";
const FALLBACK_MODEL = "openai/gpt-oss-20b";

/** Bot model id for web access: gpt-oss-20b with Groq's built-in browser_search tool. */
export const WEB_MODEL = "openai/gpt-oss-20b+web";

export type ModelChoice = { id: string; label: string; web: boolean };

/** Models offered in the bot editor. */
export const MODEL_CHOICES: ModelChoice[] = [
  { id: "qwen/qwen3.8-27b", label: "Qwen3.8 27B (default)", web: false },
  { id: "openai/gpt-oss-120b", label: "GPT-OSS 120B", web: false },
  { id: "openai/gpt-oss-20b", label: "GPT-OSS 20B (fastest)", web: false },
  { id: WEB_MODEL, label: "GPT-OSS 20B + web search", web: true },
];

export type ChatTurn = { role: "system" | "user" | "assistant"; content: string };
export type Source = { title: string; url: string };
export type Reply = { text: string; sources: Source[]; model: string };

export class GroqError extends Error {}

export function groqKeyConfigured(): boolean {
  return Boolean(process.env.EXPO_PUBLIC_GROQ_API_KEY?.trim());
}

/** Sampling settings for the default Qwen model; other models keep Groq's defaults. */
function settingsFor(model: string): Record<string, unknown> {
  if (model === WEB_MODEL) return { max_completion_tokens: 2048, tools: [{ type: "browser_search" }] };
  if (model.startsWith("qwen/")) {
    return { temperature: 0.6, max_completion_tokens: 2048, top_p: 0.95, reasoning_effort: "default" };
  }
  return { max_completion_tokens: 2048 };
}

type ErrorBody = { error?: { message?: string; code?: string } };
type Delta = { content?: string | null; executed_tools?: unknown[] };
type Chunk = {
  choices?: { delta?: Delta; message?: Delta }[];
  x_groq?: { error?: { message?: string } };
};

async function call(model: string, messages: ChatTurn[], extras: Record<string, unknown>) {
  const key = process.env.EXPO_PUBLIC_GROQ_API_KEY?.trim();
  if (!key) throw new GroqError("This build has no AI key, so bots cannot reply yet.");
  return expoFetch(GROQ_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: model === WEB_MODEL ? "openai/gpt-oss-20b" : model,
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

async function readStream(res: Response, onText: (text: string) => void): Promise<{ raw: string; sources: Source[] }> {
  let raw = "";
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
  return { raw, sources };
}

/** Streams the reply; onText gets the visible text so far. */
export async function groqReply(
  model: string,
  messages: ChatTurn[],
  onText: (text: string) => void = () => undefined,
): Promise<Reply> {
  let used = model || DEFAULT_MODEL;
  let res = await call(used, messages, settingsFor(used));
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as ErrorBody;
    const code = body.error?.code ?? "";
    if (res.status === 401) throw new GroqError("The AI key in this build was rejected.");
    if (res.status === 429) throw new GroqError("The AI service is rate limiting. Try again shortly.");
    if (res.status === 404 || code === "model_not_found" || code === "model_decommissioned") {
      // A model that is no longer served falls back to one that is.
      used = FALLBACK_MODEL;
      res = await call(used, messages, settingsFor(used));
    } else if (res.status === 400) {
      // A model that rejects a setting or tool gets the plain request instead.
      res = await call(used === WEB_MODEL ? FALLBACK_MODEL : used, messages, {});
    }
    if (!res.ok) {
      const retry = (await res.json().catch(() => ({}))) as ErrorBody;
      throw new GroqError(retry.error?.message || body.error?.message || `The AI service answered ${res.status}.`);
    }
  }
  const { raw, sources } = await readStream(res as unknown as Response, onText);
  const text = withoutThinking(raw);
  if (!text) throw new GroqError("The AI service returned an empty reply.");
  return { text, sources, model: used };
}

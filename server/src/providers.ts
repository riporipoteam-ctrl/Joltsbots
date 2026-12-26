import type { Effort, Tier } from "./catalog.ts";
import { HttpError } from "./util.ts";

export interface ProviderMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ProviderResult {
  text: string;
  model: string;
  provider: string;
  tokensIn: number;
  tokensOut: number;
  fallbacks: string[];
}

export interface RetryOptions {
  attempts?: number;
  baseDelayMs?: number;
  onRetry?: (info: { attempt: number; delayMs: number; reason: string; provider: string }) => void;
  signal?: AbortSignal;
}

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504, 529]);

export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("aborted"));
    const t = setTimeout(() => resolve(), ms);
    if (signal) {
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(t);
          reject(new Error("aborted"));
        },
        { once: true },
      );
    }
  });
}

function parseRetryAfter(header: string | null): number | null {
  if (!header) return null;
  const n = Number(header);
  if (Number.isFinite(n) && n >= 0) return Math.min(n * 1000, 15000);
  const date = Date.parse(header);
  if (Number.isFinite(date)) return Math.max(0, Math.min(date - Date.now(), 15000));
  return null;
}

async function fetchWithRetry(url: string, init: RequestInit, opts: RetryOptions = {}): Promise<Response> {
  const attempts = opts.attempts ?? 3;
  const base = opts.baseDelayMs ?? 700;
  let lastErr: Error | null = null;
  let lastStatus = 0;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(url, { ...init, signal: init.signal || undefined });
      if (res.ok) return res;
      lastStatus = res.status;
      const body = await res.text().catch(() => "");
      if (!RETRYABLE_STATUS.has(res.status)) {
        // Hard failure (400/401/403/404): do not retry, let the router fall back immediately.
        throw new HttpError(res.status, `upstream ${res.status}: ${body.slice(0, 300)}`);
      }
      const retryAfter = parseRetryAfter(res.headers.get("retry-after"));
      const delay = retryAfter ?? Math.min(base * 2 ** (attempt - 1) + Math.random() * 250, 8000);
      lastErr = new Error(`upstream ${res.status}: ${body.slice(0, 200)}`);
      if (attempt < attempts) {
        opts.onRetry?.({ attempt, delayMs: Math.round(delay), reason: `HTTP ${res.status}`, provider: new URL(url).host });
        await sleep(delay, opts.signal);
        continue;
      }
    } catch (err) {
      if (err instanceof HttpError) throw err;
      lastErr = err instanceof Error ? err : new Error(String(err));
      if (attempt < attempts) {
        const delay = Math.min(base * 2 ** (attempt - 1) + Math.random() * 250, 8000);
        opts.onRetry?.({ attempt, delayMs: Math.round(delay), reason: lastErr.message.slice(0, 120), provider: new URL(url).host });
        await sleep(delay, opts.signal);
        continue;
      }
    }
  }
  throw new HttpError(lastStatus || 503, lastErr?.message || "Provider unavailable");
}

// ---------------------------------------------------------------------------
// Gemini native API (Google AI Studio key). Free tier, no card required.
// ---------------------------------------------------------------------------
export async function callGemini(params: {
  apiKey: string;
  model: string;
  messages: ProviderMessage[];
  maxTokens: number;
  temperature?: number;
  thinkingLevel?: string;
  opts?: RetryOptions;
}): Promise<{ text: string; tokensIn: number; tokensOut: number; model: string }> {
  const { apiKey, model, messages, maxTokens, thinkingLevel } = params;
  const systemParts = messages.filter((m) => m.role === "system").map((m) => m.content);
  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content || "(empty)" }],
    }));
  if (!contents.length) contents.push({ role: "user", parts: [{ text: "(empty)" }] });
  const body: Record<string, unknown> = {
    contents,
    generationConfig: {
      maxOutputTokens: maxTokens,
      temperature: params.temperature ?? 0.6,
    },
  };
  if (systemParts.length) {
    body.systemInstruction = { parts: [{ text: systemParts.join("\n\n") }] };
  }
  if (thinkingLevel && thinkingLevel !== "none") {
    // Gemini 2.5+ thinking config: numeric budget or level depending on model family.
    if (thinkingLevel === "minimal") body.generationConfig = { ...(body.generationConfig as object), thinkingConfig: { thinkingBudget: 0 } };
    else if (thinkingLevel === "low") body.generationConfig = { ...(body.generationConfig as object), thinkingConfig: { thinkingBudget: 512 } };
    else if (thinkingLevel === "medium") body.generationConfig = { ...(body.generationConfig as object), thinkingConfig: { thinkingBudget: 2048 } };
    else if (thinkingLevel === "high") body.generationConfig = { ...(body.generationConfig as object), thinkingConfig: { thinkingBudget: 8192 } };
    else if (thinkingLevel === "xhigh") body.generationConfig = { ...(body.generationConfig as object), thinkingConfig: { thinkingBudget: 16384 } };
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetchWithRetry(
    url,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    },
    params.opts,
  );
  const json = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    error?: { message?: string };
  };
  const text = (json.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
  if (!text) throw new HttpError(502, `Gemini returned no text (${json.candidates?.[0]?.finishReason || json.error?.message || "empty"})`);
  return {
    text,
    tokensIn: json.usageMetadata?.promptTokenCount || 0,
    tokensOut: json.usageMetadata?.candidatesTokenCount || 0,
    model,
  };
}

// ---------------------------------------------------------------------------
// Groq (OpenAI-compatible). Free tier, no card required.
// ---------------------------------------------------------------------------
export async function callGroq(params: {
  apiKey: string;
  model: string;
  messages: ProviderMessage[];
  maxTokens: number;
  temperature?: number;
  opts?: RetryOptions;
}): Promise<{ text: string; tokensIn: number; tokensOut: number; model: string }> {
  const res = await fetchWithRetry(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${params.apiKey}` },
      body: JSON.stringify({
        model: params.model,
        messages: params.messages,
        max_tokens: params.maxTokens,
        temperature: params.temperature ?? 0.6,
      }),
    },
    params.opts,
  );
  const json = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const text = json.choices?.[0]?.message?.content || "";
  if (!text) throw new HttpError(502, "Groq returned no text");
  return {
    text,
    tokensIn: json.usage?.prompt_tokens || 0,
    tokensOut: json.usage?.completion_tokens || 0,
    model: params.model,
  };
}

// ---------------------------------------------------------------------------
// OpenRouter free models (OpenAI-compatible). Free tier, no card required.
// ---------------------------------------------------------------------------
export async function callOpenRouter(params: {
  apiKey: string;
  model: string;
  messages: ProviderMessage[];
  maxTokens: number;
  temperature?: number;
  opts?: RetryOptions;
}): Promise<{ text: string; tokensIn: number; tokensOut: number; model: string }> {
  const res = await fetchWithRetry(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${params.apiKey}`,
        "HTTP-Referer": "https://jolts.freemilk.app",
        "X-Title": "jolts",
      },
      body: JSON.stringify({
        model: params.model,
        messages: params.messages,
        max_tokens: params.maxTokens,
        temperature: params.temperature ?? 0.6,
      }),
    },
    params.opts,
  );
  const json = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    model?: string;
  };
  const text = json.choices?.[0]?.message?.content || "";
  if (!text) throw new HttpError(502, "OpenRouter returned no text");
  return {
    text,
    tokensIn: json.usage?.prompt_tokens || 0,
    tokensOut: json.usage?.completion_tokens || 0,
    model: json.model || params.model,
  };
}

// ---------------------------------------------------------------------------
// Pollinations (OpenAI-compatible, anonymous tier allowed). No card needed.
// Anonymous tier currently exposes `openai-fast` (Nemotron 3.5 Lightning).
// ---------------------------------------------------------------------------
export async function callPollinations(params: {
  apiKey?: string;
  model: string;
  messages: ProviderMessage[];
  maxTokens: number;
  temperature?: number;
  opts?: RetryOptions;
}): Promise<{ text: string; tokensIn: number; tokensOut: number; model: string }> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (params.apiKey) headers.authorization = `Bearer ${params.apiKey}`;
  const res = await fetchWithRetry(
    "https://gen.pollinations.ai/v1/chat/completions",
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: params.model,
        messages: params.messages,
        max_tokens: Math.min(params.maxTokens, 4096),
        temperature: params.temperature ?? 0.6,
      }),
    },
    params.opts,
  );
  const json = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    model?: string;
  };
  const text = json.choices?.[0]?.message?.content || "";
  if (!text) throw new HttpError(502, "Pollinations returned no text");
  return {
    text,
    tokensIn: json.usage?.prompt_tokens || 0,
    tokensOut: json.usage?.completion_tokens || 0,
    model: json.model || params.model,
  };
}

export interface ProviderCandidate {
  provider: "gemini" | "groq" | "openrouter" | "pollinations";
  model: string;
  label: string;
  configured: () => boolean;
  call: (input: {
    messages: ProviderMessage[];
    maxTokens: number;
    thinking: string;
    temperature?: number;
    opts?: RetryOptions;
  }) => Promise<{ text: string; tokensIn: number; tokensOut: number; model: string }>;
}

export interface RouterConfig {
  s1Chain: ProviderCandidate[];
  s2Chain: ProviderCandidate[];
  providerStatus: () => Record<string, boolean>;
}

export interface ProviderKeys {
  gemini?: string;
  groq?: string;
  openrouter?: string;
  pollinations?: string;
}

export function buildChains(overrides: ProviderKeys = {}): RouterConfig {
  const geminiKey = () => overrides.gemini || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";
  const groqKey = () => overrides.groq || process.env.GROQ_API_KEY || "";
  const openrouterKey = () => overrides.openrouter || process.env.OPENROUTER_API_KEY || "";
  const pollinationsKey = () => overrides.pollinations || process.env.POLLINATIONS_API_KEY || "";

  const geminiModel = (name: string, fallback: string) => process.env[name] || fallback;

  const s1: ProviderCandidate[] = [
    {
      provider: "gemini",
      model: geminiModel("GEMINI_S1_MODEL", "gemini-4-hydrogen"),
      label: "S1 · Gemini Hydrogen",
      configured: () => Boolean(geminiKey()),
      call: (i) =>
        callGemini({
          apiKey: geminiKey(),
          model: geminiModel("GEMINI_S1_MODEL", "gemini-4-hydrogen"),
          messages: i.messages,
          maxTokens: i.maxTokens,
          thinkingLevel: i.thinking,
          opts: i.opts,
          temperature: i.temperature,
        }),
    },
    {
      provider: "gemini",
      model: geminiModel("GEMINI_FLASH_LITE_MODEL", "gemini-2.5-flash-lite"),
      label: "Gemini Flash-Lite",
      configured: () => Boolean(geminiKey()),
      call: (i) =>
        callGemini({
          apiKey: geminiKey(),
          model: geminiModel("GEMINI_FLASH_LITE_MODEL", "gemini-2.5-flash-lite"),
          messages: i.messages,
          maxTokens: i.maxTokens,
          thinkingLevel: "none",
          opts: i.opts,
          temperature: i.temperature,
        }),
    },
    {
      provider: "groq",
      model: "openai/gpt-oss-20b",
      label: "Groq gpt-oss-20b",
      configured: () => Boolean(groqKey()),
      call: (i) =>
        callGroq({
          apiKey: groqKey(),
          model: "openai/gpt-oss-20b",
          messages: i.messages,
          maxTokens: i.maxTokens,
          opts: i.opts,
          temperature: i.temperature,
        }),
    },
    {
      provider: "gemini",
      model: geminiModel("GEMINI_GEMMA_MODEL", "gemma-4-31b-it"),
      label: "Gemma 3 27B",
      configured: () => Boolean(geminiKey()),
      call: (i) =>
        callGemini({
          apiKey: geminiKey(),
          model: geminiModel("GEMINI_GEMMA_MODEL", "gemma-4-31b-it"),
          messages: i.messages,
          maxTokens: i.maxTokens,
          thinkingLevel: "none",
          opts: i.opts,
          temperature: i.temperature,
        }),
    },
    {
      provider: "groq",
      model: "openai/gpt-oss-120b",
      label: "Groq gpt-oss-120b",
      configured: () => Boolean(groqKey()),
      call: (i) =>
        callGroq({
          apiKey: groqKey(),
          model: "openai/gpt-oss-120b",
          messages: i.messages,
          maxTokens: i.maxTokens,
          opts: i.opts,
          temperature: i.temperature,
        }),
    },
    {
      provider: "pollinations",
      model: "openai-fast",
      label: "Pollinations openai-fast",
      configured: () => true,
      call: (i) =>
        callPollinations({
          apiKey: pollinationsKey(),
          model: "openai-fast",
          messages: i.messages,
          maxTokens: i.maxTokens,
          opts: i.opts,
          temperature: i.temperature,
        }),
    },
  ];

  const s2: ProviderCandidate[] = [
    {
      provider: "gemini",
      model: geminiModel("GEMINI_S2_MODEL", "gemini-helium"),
      label: "S2 · Gemini Helium",
      configured: () => Boolean(geminiKey()),
      call: (i) =>
        callGemini({
          apiKey: geminiKey(),
          model: geminiModel("GEMINI_S2_MODEL", "gemini-helium"),
          messages: i.messages,
          maxTokens: i.maxTokens,
          thinkingLevel: i.thinking,
          opts: i.opts,
          temperature: i.temperature,
        }),
    },
    // Honest fallback: S2 degrades to the strongest available free model.
    ...s1,
    {
      provider: "openrouter",
      model: process.env.OPENROUTER_S2_MODEL || "deepseek/deepseek-r1-0528:free",
      label: "OpenRouter free reasoning model",
      configured: () => Boolean(openrouterKey()),
      call: (i) =>
        callOpenRouter({
          apiKey: openrouterKey(),
          model: process.env.OPENROUTER_S2_MODEL || "deepseek/deepseek-r1-0528:free",
          messages: i.messages,
          maxTokens: i.maxTokens,
          opts: i.opts,
          temperature: i.temperature,
        }),
    },
    {
      provider: "openrouter",
      model: process.env.OPENROUTER_S2_FALLBACK_MODEL || "meta-llama/llama-3.3-70b-instruct:free",
      label: "OpenRouter free Llama 3.3 70B",
      configured: () => Boolean(openrouterKey()),
      call: (i) =>
        callOpenRouter({
          apiKey: openrouterKey(),
          model: process.env.OPENROUTER_S2_FALLBACK_MODEL || "meta-llama/llama-3.3-70b-instruct:free",
          messages: i.messages,
          maxTokens: i.maxTokens,
          opts: i.opts,
          temperature: i.temperature,
        }),
    },
  ];

  return {
    s1Chain: s1,
    s2Chain: s2,
    providerStatus: () => ({
      geminiConfigured: Boolean(geminiKey()),
      groqConfigured: Boolean(groqKey()),
      openrouterConfigured: Boolean(openrouterKey()),
      pollinationsConfigured: true,
      pollinationsKey: Boolean(pollinationsKey()),
    }),
  };
}

export interface RoutedResult {
  text: string;
  provider: string;
  model: string;
  label: string;
  tokensIn: number;
  tokensOut: number;
  fallbacks: string[];
  effort: Effort;
  tier: Tier;
  notes: string[];
  attempts: { label: string; ok: boolean; error?: string; ms: number }[];
}

export function publicModelInfo() {
  return {
    tiers: {
      s1: {
        name: "S1",
        model: "Gemini Hydrogen",
        free: true,
        chain: ["Gemini Hydrogen", "Gemini Flash-Lite", "Gemma 3 27B", "Groq gpt-oss-20b", "Pollinations openai-fast"],
      },
      s2: {
        name: "S2",
        model: "Gemini Helium",
        free: false,
        unlock: "Invite friends or earn credits — never paid with money.",
        chain: ["Gemini Helium", "Gemini Hydrogen", "Gemini Flash-Lite", "Groq gpt-oss-120b", "OpenRouter free models"],
      },
    },
    efforts: {
      low: { label: "Low", summary: "Minimal thinking · fast · quota-saving", credits: 0 },
      medium: { label: "Medium", summary: "Balanced everyday work", credits: 0 },
      high: { label: "High", summary: "Deep thinking for multi-step work", credits: 0 },
      max: { label: "Max", summary: "xhigh effort · hardest tasks · S2 only", credits: 1, tier: "s2" },
    },
  };
}

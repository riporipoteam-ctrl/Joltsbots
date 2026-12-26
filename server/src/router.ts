import type { Effort, Tier } from "./catalog.ts";
import { EFFORT_INFO } from "./catalog.ts";
import { HttpError } from "./util.ts";
import { buildChains, type ProviderCandidate, type ProviderKeys, type ProviderMessage, type RoutedResult } from "./providers.ts";

interface QueueItem {
  tier: Tier;
  run: () => void;
}

/** Fair queue with S2 priority: S2 jobs jump ahead of S1 jobs but S1 never starves. */
class FairQueue {
  private active = 0;
  private s2: QueueItem[] = [];
  private s1: QueueItem[] = [];
  private s1Streak = 0;
  private limit: number;
  private perUserActive = new Map<string, number>();
  constructor(limit: number) {
    this.limit = limit;
  }
  setLimit(n: number) {
    this.limit = Math.max(1, n);
    this.pump();
  }
  enqueue(item: QueueItem, done: () => void): () => void {
    let cancelled = false;
    const wrapped: QueueItem = {
      tier: item.tier,
      run: () => {
        if (cancelled) {
          done();
          this.pump();
          return;
        }
        item.run();
      },
    };
    if (item.tier === "s2") this.s2.push(wrapped);
    else this.s1.push(wrapped);
    this.pump();
    return () => {
      cancelled = true;
    };
  }
  release() {
    this.active = Math.max(0, this.active - 1);
    this.pump();
  }
  private pump() {
    while (this.active < this.limit && (this.s2.length || this.s1.length)) {
      let next: QueueItem | undefined;
      if (this.s2.length && (this.s1.length === 0 || this.s1Streak < 2)) {
        next = this.s2.shift();
        this.s1Streak = 0;
      } else {
        next = this.s1.shift();
        this.s1Streak++;
      }
      if (!next) break;
      this.active++;
      next.run();
    }
  }
  pending(): number {
    return this.s1.length + this.s2.length;
  }
  activeCount(): number {
    return this.active;
  }
}

export const queue = new FairQueue(6);

export interface RunModelInput {
  tier: Tier;
  effort: Effort;
  messages: ProviderMessage[];
  maxTokens?: number;
  priorityTaskId?: string;
  signal?: AbortSignal;
  onActivity?: (line: string) => void;
  keys?: ProviderKeys;
}

const defaultChains = buildChains();

export function providerStatus() {
  return defaultChains.providerStatus();
}

export function maxTokensFor(effort: Effort): number {
  switch (effort) {
    case "low":
      return 900;
    case "medium":
      return 1600;
    case "high":
      return 2600;
    case "max":
      return 3600;
  }
}

function chainFor(tier: Tier, effort: Effort, keys?: ProviderKeys): ProviderCandidate[] {
  const chains = keys ? buildChains(keys) : defaultChains;
  const source = tier === "s2" ? [...chains.s2Chain, ...chains.s1Chain] : chains.s1Chain;
  const seen = new Set<string>();
  return source.filter((c) => {
    const k = `${c.provider}:${c.model}`;
    if (seen.has(k) || !c.configured()) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Runs a completion through the announced fallback chain.
 * - Retries 429/5xx with exponential backoff inside providers.fetchWithRetry.
 * - Falls over on hard errors (404 model missing, 401 invalid key, no text).
 * - Never silently dies: throws only when every candidate failed, with each attempt listed.
 */
export async function runModel(input: RunModelInput): Promise<RoutedResult> {
  const candidates = chainFor(input.tier, input.effort, input.keys);
  if (!candidates.length) throw new HttpError(503, "No model providers are configured. Add a provider key in server environment variables.");
  const fallbacks: string[] = [];
  const attempts: RoutedResult["attempts"] = [];
  const notes: string[] = [];
  const effortInfo = EFFORT_INFO[input.effort];
  const maxTokens = input.maxTokens ?? maxTokensFor(input.effort);

  for (const candidate of candidates) {
    const started = Date.now();
    try {
      input.onActivity?.(`Contacting ${candidate.label}…`);
      const res = await candidate.call({
        messages: input.messages,
        maxTokens,
        thinking: effortInfo.thinking,
        temperature: input.effort === "low" ? 0.5 : 0.65,
        opts: {
          attempts: 3,
          baseDelayMs: 600,
          signal: input.signal,
          onRetry: (r) => {
            const line = `${candidate.label}: ${r.reason} — retry ${r.attempt} in ${(r.delayMs / 1000).toFixed(1)}s`;
            notes.push(line);
            input.onActivity?.(line);
          },
        },
      });
      attempts.push({ label: candidate.label, ok: true, ms: Date.now() - started });
      return {
        text: res.text,
        provider: candidate.provider,
        model: res.model,
        label: candidate.label,
        tokensIn: res.tokensIn,
        tokensOut: res.tokensOut,
        fallbacks,
        effort: input.effort,
        tier: input.tier,
        notes,
        attempts,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      attempts.push({ label: candidate.label, ok: false, error: message.slice(0, 200), ms: Date.now() - started });
      fallbacks.push(candidate.label);
      input.onActivity?.(`${candidate.label} unavailable (${message.slice(0, 90)}) — falling back…`);
      if (input.signal?.aborted) break;
    }
  }
  const detail = attempts.map((a) => `${a.label}: ${a.error}`).join("; ");
  throw new HttpError(503, `Every model in the ${input.tier.toUpperCase()} chain is unavailable right now (${detail}). None answered, so no usage was charged.`, "ALL_PROVIDERS_DOWN");
}

/** Single-shot completion helper for internal jobs (summaries, recaps, titles, skill drafts). */
export async function quickComplete(params: {
  tier: Tier;
  effort: Effort;
  system: string;
  user: string;
  maxTokens?: number;
  onActivity?: (line: string) => void;
}): Promise<RoutedResult> {
  return runModel({
    tier: params.tier,
    effort: params.effort,
    messages: [
      { role: "system", content: params.system },
      { role: "user", content: params.user },
    ],
    maxTokens: params.maxTokens,
    onActivity: params.onActivity,
  });
}

/** Parse a JSON object out of model output (handles code fences and surrounding prose). */
export function extractJson<T = unknown>(text: string): T | null {
  const trimmed = text.trim();
  const candidates: string[] = [];
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) candidates.push(fence[1].trim());
  candidates.push(trimmed);
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first !== -1 && last > first) candidates.push(trimmed.slice(first, last + 1));
  for (const c of candidates) {
    try {
      return JSON.parse(c) as T;
    } catch {
      /* keep trying */
    }
  }
  return null;
}

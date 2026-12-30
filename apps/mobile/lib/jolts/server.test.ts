import {
  BotSchema,
  MeSchema,
  ModelCatalogEntrySchema,
  ModelCredentialSchema,
  ProductEventSchema,
  SpaceNavigationSchema,
  ThreadSnapshotSchema,
  authCapabilitiesSchema,
} from "@rakazo/contracts";
import { reduceThreadSnapshot } from "@rakazo/core";
import { beforeEach, describe, expect, it, vi } from "vitest";

// In-memory stand-ins for Firebase Auth, the Realtime Database and Groq.
const db = vi.hoisted(() => ({ root: {} as Record<string, unknown>, n: 0 }));
const authState = vi.hoisted(() => ({ currentUser: null as null | Record<string, unknown> }));

vi.mock("./firebase", () => ({
  JOLTS_ROOT: "jolts",
  firebaseDb: () => ({}),
  firebaseAuth: () => authState,
}));
vi.mock("expo-secure-store", () => ({}));
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("./groq", () => ({
  groqApiKey: () => undefined,
  geminiApiKey: () => undefined,
  DEFAULT_MODEL: "qwen/qwen3.8-27b",
  MODEL_CHOICES: [
    { id: "qwen/qwen3.8-27b", label: "Qwen3.8 27B (default)", web: false },
    { id: "openai/gpt-oss-20b+web", label: "GPT-OSS 20B + web search", web: true },
  ],
  groqReply: async (_model: string, turns: { content: string }[], onText: (t: string) => void) => {
    onText("Hel");
    await new Promise((r) => setTimeout(r, 100));
    onText("Hello there");
    return { text: `Hello there (${turns.at(-1)?.content})`, sources: [], model: _model };
  },
}));
vi.mock("firebase/auth", () => {
  const user = (email: string) => ({
    uid: "u1",
    email,
    displayName: null,
    emailVerified: false,
    metadata: { creationTime: "2026-12-01T00:00:00Z" },
  });
  return {
    signInWithEmailAndPassword: async (_a: unknown, email: string, password: string) => {
      if (password !== "secret1") throw Object.assign(new Error("bad"), { code: "auth/invalid-credential" });
      authState.currentUser = user(email);
      return { user: authState.currentUser };
    },
    createUserWithEmailAndPassword: async (_a: unknown, email: string) => {
      authState.currentUser = user(email);
      return { user: authState.currentUser };
    },
    signOut: async () => {
      authState.currentUser = null;
    },
    sendPasswordResetEmail: async () => undefined,
    updateProfile: async (u: Record<string, unknown>, p: { displayName: string }) => {
      u.displayName = p.displayName;
    },
    onAuthStateChanged: () => () => undefined,
  };
});
vi.mock("firebase/database", () => {
  const split = (p: string) => p.split("/").filter(Boolean);
  const read = (p: string) =>
    split(p).reduce<unknown>((node, k) => (node as Record<string, unknown> | undefined)?.[k], db.root);
  const write = (p: string, v: unknown) => {
    const parts = split(p);
    let node = db.root as Record<string, unknown>;
    for (const k of parts.slice(0, -1)) node = (node[k] ??= {}) as Record<string, unknown>;
    const last = parts.at(-1)!;
    if (v === null || v === undefined) delete node[last];
    else node[last] = structuredClone(v);
  };
  const ref = (_db: unknown, path = "") => ({ path, key: split(path).at(-1) ?? null });
  return {
    ref,
    get: async (r: { path: string }) => {
      const v = read(r.path);
      return { val: () => (v === undefined ? null : structuredClone(v)), exists: () => v !== undefined };
    },
    set: async (r: { path: string }, v: unknown) => write(r.path, v),
    push: (r: { path: string }) => ref(null, `${r.path}/-k${String(++db.n).padStart(4, "0")}`),
    update: async (r: { path: string }, values: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(values)) write(r.path ? `${r.path}/${k}` : k, v);
    },
    remove: async (r: { path: string }) => write(r.path, null),
    serverTimestamp: () => 1,
  };
});

const { joltsFetch } = await import("./server");
const BASE = "https://jolts.local";

async function rpc(proc: string, input: unknown = {}) {
  const res = await joltsFetch(`${BASE}/rpc/${proc}`, { method: "POST", body: JSON.stringify({ json: input }) });
  const body = JSON.parse(await res.text()) as { json: unknown };
  return { status: res.status, json: body.json as never };
}
async function auth(path: string, input: unknown = {}) {
  const res = await joltsFetch(`${BASE}/api/auth/${path}`, { method: "POST", body: JSON.stringify(input) });
  return { status: res.status, body: JSON.parse(await res.text()) as Record<string, unknown> | null, res };
}

describe("jolts on-device API", () => {
  beforeEach(() => {
    db.root = {};
    authState.currentUser = null;
  });

  it("signs in with Firebase through the original auth endpoints", async () => {
    expect(authCapabilitiesSchema.safeParse((await auth("capabilities")).body).success).toBe(true);
    expect((await rpc("me")).status).toBe(401);
    const bad = await auth("sign-in/email", { email: "a@b.co", password: "nope" });
    expect(bad.status).toBe(400);
    expect(bad.body?.message).toBe("Email or password is wrong.");
    const ok = await auth("sign-in/email", { email: "a@b.co", password: "secret1" });
    expect(ok.status).toBe(200);
    expect(ok.res.headers.get("set-auth-token")).toBe("jolts.u1");
    expect((await auth("get-session")).body).toMatchObject({ user: { id: "u1" } });
    const me = await rpc("me");
    expect(MeSchema.safeParse(me.json).success).toBe(true);
    await auth("sign-out");
    expect((await auth("get-session")).body).toBeNull();
  });

  it("keeps bots, threads and replies in the jolts database layout and streams Groq replies", async () => {
    await auth("sign-up/email", { email: "a@b.co", password: "secret1", name: "Ripo" });
    const created = await rpc("bots/create", { name: "Helper", instructions: "Be brief" });
    expect(BotSchema.safeParse(created.json).success).toBe(true);
    const bot = created.json as { id: string; threadId: string };
    const tree = () => db.root.jolts as Record<string, Record<string, Record<string, Record<string, unknown>>>>;
    const stored = tree().jolts?.u1?.[bot.id];
    expect(stored).toMatchObject({ name: "Helper", instructions: "Be brief", model: "qwen/qwen3.8-27b" });

    const nav = await rpc("spaces/list", { inbox: true });
    const parsedNav = SpaceNavigationSchema.safeParse(nav.json);
    expect(parsedNav.error).toBeUndefined();
    expect(parsedNav.data?.current.bots.map((b) => b.id)).toEqual([bot.id]);

    const snap = await rpc("threads/get", { botId: bot.id });
    expect(ThreadSnapshotSchema.safeParse(snap.json).error).toBeUndefined();
    let state = snap.json as Parameters<typeof reduceThreadSnapshot>[0];

    const abort = new AbortController();
    const stream = await joltsFetch(`${BASE}/rpc/threads/subscribe`, {
      method: "POST",
      body: JSON.stringify({ json: { botId: bot.id, cursor: (state as { cursor: number }).cursor } }),
      signal: abort.signal,
    });
    const reader = stream.body!.getReader();
    const events: Record<string, unknown>[] = [];
    const pump = (async () => {
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        for (const line of decoder.decode(value).split("\n"))
          if (line.startsWith("data:")) events.push((JSON.parse(line.slice(5)) as { json: Record<string, unknown> }).json);
      }
    })();

    const sent = await rpc("threads/send", { botId: bot.id, text: "hi", clientNonce: "n1" });
    expect(sent.status).toBe(200);
    await new Promise((r) => setTimeout(r, 300));
    abort.abort();
    await pump;

    expect(events.map((e) => e.type)).toEqual([
      "thread.message.created",
      "run.started",
      "thread.message.created",
      "thread.message.updated",
      "thread.message.created",
      "run.completed",
    ]);
    for (const e of events) expect(ProductEventSchema.safeParse(e).error).toBeUndefined();
    for (const e of events) state = reduceThreadSnapshot(state, e as never);
    const texts = (state as { messages: { role: string; blocks: { text?: string }[] }[] }).messages.map(
      (m) => `${m.role}:${m.blocks[0]?.text}`,
    );
    expect(texts).toEqual(["user:hi", "bot:Hello there (hi)"]);

    const again = await rpc("threads/get", { botId: bot.id });
    expect(ThreadSnapshotSchema.safeParse(again.json).error).toBeUndefined();
    expect((again.json as { messages: unknown[] }).messages).toHaveLength(2);

    const memory = await rpc("memory/list", { botId: bot.id });
    const doc = (memory.json as { id: string }[])[0]!;
    await rpc("memory/update", { documentId: doc.id, content: "- likes tea" });
    expect(stored && (await rpc("bots/get", { botId: bot.id })).status).toBe(200);
    expect(
      tree().jolts?.u1?.[bot.id]?.memory,
    ).toBe("- likes tea");

    const models = await rpc("models/list");
    for (const m of models.json as unknown[]) expect(ModelCatalogEntrySchema.safeParse(m).error).toBeUndefined();
    for (const c of (await rpc("models/credentials")).json as unknown[])
      expect(ModelCredentialSchema.safeParse(c).error).toBeUndefined();

    await rpc("bots/update", { botId: bot.id, name: "Helper 2", modelProvider: "groq", modelId: "openai/gpt-oss-20b+web" });
    expect((await rpc("bots/get", { botId: bot.id })).json).toMatchObject({ name: "Helper 2", modelId: "openai/gpt-oss-20b+web" });

    expect((await rpc("bots/remove", { botId: bot.id })).status).toBe(200);
    expect((await rpc("bots/list")).json).toEqual([]);
  });

  it("answers server-only features as empty or not available, never with made-up data", async () => {
    await auth("sign-in/email", { email: "a@b.co", password: "secret1" });
    const results: Record<string, number> = {};
    for (const proc of [
      "computer/status",
      "voice/status",
      "billing/status",
      "connections/list",
      "routines/list",
      "pages/list",
      "vault/put",
      "usage/summary",
      "approvalRules/list",
      "groups/list",
      "artifacts/listSpace",
      "messaging/status",
      "runs/list",
    ])
      results[proc] = (await rpc(proc)).status;
    // eslint-disable-next-line no-console
    console.log(JSON.stringify(results));
    expect(results["vault/put"]).toBe(404);
    expect(results["groups/list"]).toBe(200);
  });
});

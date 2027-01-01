// jolts has no server. The original app screens still speak their server's protocol (oRPC under
// /rpc/* and better-auth under /api/auth/*), so every request to JOLTS_API_BASE is answered here,
// on the device, from Firebase (auth + Realtime Database) and Groq. Anything that needs a real
// server (computers, browser, integrations, billing, voice, ...) answers with an empty result the
// screens already handle, or a plain "not available in jolts" error. Nothing is faked.
import { BOT_COLORS, appContract } from "@rakazo/contracts";
import { callIdFromClientNonce } from "@rakazo/core";
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import { get, push, ref, remove, serverTimestamp, set, update } from "firebase/database";
import * as z from "zod";
import { JOLTS_ROOT, firebaseAuth, firebaseDb } from "./firebase";
import { type ChatTurn, type ContentPart, VISION_MODEL, DEFAULT_MODEL, MODEL_CHOICES, S1_MODEL, S2_MODEL, groqReply, modelLabel, normalizeModel } from "./groq";
import { LIMITS, countS2Message, countWeeklyMessage } from "./usage";
import { claimDailyCoins, isAdminEmail, isBanned } from "./plans";
import { FISH_DEFAULT_VOICE, FISH_VOICES, fishConfigured, fishSpeak, splitForSpeech } from "./fish";
import { transcribeVoice, transcriptionConfigured } from "./transcribe";
import { searchWeb } from "./search";
import { authErrorText } from "./session";

import { JOLTS_API_BASE } from "../api/server-config";

export { JOLTS_API_BASE };
export const isJoltsUrl = (url: string) => url === JOLTS_API_BASE || url.startsWith(`${JOLTS_API_BASE}/`);

const GROQ_PROVIDER = "groq";
const GROQ_CREDENTIAL = "groq";
const NOT_AVAILABLE = "This isn't available in jolts yet.";

class RpcFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code = "NOT_FOUND",
  ) {
    super(message);
  }
}
const notAvailable = () => new RpcFailure(404, NOT_AVAILABLE, "NOT_AVAILABLE");
const unauthorized = () => new RpcFailure(401, "Sign in again", "UNAUTHORIZED");

// ---------------------------------------------------------------------------------------------
// A Response the app's readers accept (they read `body.getReader()`, `headers`, `url`).

const encoder: { encode(text: string): Uint8Array } =
  typeof TextEncoder === "function" ? new TextEncoder() : { encode: utf8 };
function utf8(text: string): Uint8Array {
  const out: number[] = [];
  for (const ch of text) {
    let c = ch.codePointAt(0) ?? 0;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else {
      c = Math.min(c, 0x10ffff);
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
  }
  return new Uint8Array(out);
}

type Chunks = { next(): Promise<Uint8Array | null>; cancel(): void };

function makeResponse(
  url: string,
  status: number,
  chunks: Chunks,
  headers: Record<string, string> = {},
): Response {
  let locked = false;
  const readAll = async () => {
    let text = "";
    const decoder = new TextDecoder();
    for (;;) {
      const chunk = await chunks.next();
      if (!chunk) break;
      text += decoder.decode(chunk, { stream: true });
    }
    return text + decoder.decode();
  };
  const body = {
    locked: false,
    getReader() {
      locked = true;
      return {
        read: async () => {
          const value = await chunks.next();
          return value ? { done: false, value } : { done: true, value: undefined };
        },
        cancel: async () => chunks.cancel(),
        releaseLock: () => {
          locked = false;
        },
        closed: Promise.resolve(undefined),
      };
    },
    cancel: async () => chunks.cancel(),
  };
  const response = {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    url,
    redirected: false,
    type: "basic",
    headers: new Headers({ "content-type": "application/json", ...headers }),
    body,
    get bodyUsed() {
      return locked;
    },
    text: readAll,
    json: async () => JSON.parse(await readAll()),
    arrayBuffer: async () => encoder.encode(await readAll()).buffer,
    clone: () => response,
  };
  return response as unknown as Response;
}

function jsonResponse(url: string, status: number, value: unknown, headers?: Record<string, string>) {
  let pending: Uint8Array | null = encoder.encode(value === undefined ? "" : JSON.stringify(value));
  return makeResponse(
    url,
    status,
    {
      next: async () => {
        const out = pending;
        pending = null;
        return out && out.byteLength ? out : null;
      },
      cancel: () => {
        pending = null;
      },
    },
    headers,
  );
}

// ---------------------------------------------------------------------------------------------
// Session

async function currentUser(): Promise<User | null> {
  const auth = firebaseAuth();
  const ready = (auth as unknown as { authStateReady?: () => Promise<void> }).authStateReady;
  if (ready) await ready.call(auth).catch(() => undefined);
  return auth.currentUser;
}
const profiled = new Set<string>();
async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) throw unauthorized();
  if (!profiled.has(user.uid)) {
    profiled.add(user.uid);
    await update(dbRef("users", user.uid), { email: user.email ?? "", name: displayName(user) }).catch(() => undefined);
  }
  if (await isBanned(user.uid).catch(() => false)) {
    throw new RpcFailure(403, "This account has been banned.", "BANNED");
  }
  return user;
}
const spaceIdFor = (uid: string) => `space-${uid}`;
const tokenFor = (user: User) => `jolts.${user.uid}`;
const displayName = (user: User) => user.displayName?.trim() || user.email?.split("@")[0] || "You";

// ---------------------------------------------------------------------------------------------
// Data (the same RTDB layout the rest of jolts uses: jolts/{jolts,chats,messages,users}/{uid})

const dbPath = (...parts: string[]) => [JOLTS_ROOT, ...parts].join("/");
const dbRef = (...parts: string[]) => ref(firebaseDb(), dbPath(...parts));

type StoredBot = {
  name?: string;
  instructions?: string;
  model?: string;
  memory?: string;
  createdAt?: number;
  updatedAt?: number;
  /** The original app's bot settings, kept beside the jolts fields. */
  rk?: Record<string, unknown>;
};
type StoredChat = { botId?: string; title?: string; createdAt?: number; updatedAt?: number };
type StoredMessage = {
  pages?: { id: string; version: number; title: string }[];
  role?: "user" | "assistant" | "error";
  text?: string;
  createdAt?: number;
  seq?: number;
  model?: string;
  sources?: { title?: string; url?: string }[];
  clientNonce?: string;
  replyTo?: string;
  botId?: string;
  /** Set on bot-to-bot messages: the sending bot and its name. */
  fromName?: string;
  crossBot?: boolean;
  callId?: string;
  /** Files the bot made in this reply (websites, code), shown as previewable file cards. */
  files?: { id: string; name: string; mimeType: string; size: number }[];
};

const iso = (ms: number | undefined) => new Date(typeof ms === "number" && ms > 0 ? ms : Date.now()).toISOString();

function colorFor(id: string): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return BOT_COLORS.length ? BOT_COLORS[h % BOT_COLORS.length]! : "#6C5CE7";
}

/** Old bots were saved with the Qwen id as their default; only a bot the user switched to S2 runs on S2. */
const modelIdOf = (bot: StoredBot) => (bot.rk?.s2 === true ? S2_MODEL : S1_MODEL);

async function readBots(uid: string): Promise<Record<string, StoredBot>> {
  return ((await get(dbRef("jolts", uid))).val() as Record<string, StoredBot> | null) ?? {};
}
async function readBot(uid: string, botId: string): Promise<StoredBot> {
  const value = (await get(dbRef("jolts", uid, botId))).val() as StoredBot | null;
  if (!value) throw new RpcFailure(404, "That bot no longer exists.", "NOT_FOUND");
  return value;
}

function toBot(uid: string, id: string, bot: StoredBot) {
  const rk = bot.rk ?? {};
  const str = (key: string, fallback: string) => (typeof rk[key] === "string" ? (rk[key] as string) : fallback);
  const bool = (key: string, fallback: boolean) => (typeof rk[key] === "boolean" ? (rk[key] as boolean) : fallback);
  return {
    id,
    spaceId: spaceIdFor(uid),
    ownerId: uid,
    name: bot.name || "Bot",
    title: str("title", ""),
    description: str("description", ""),
    instructions: bot.instructions ?? "",
    color: str("color", colorFor(id)),
    avatarSet: (rk.avatarSet as string | undefined) ?? "organic",
    notifyOnFinish: bool("notifyOnFinish", true),
    muted: bool("muted", false),
    pinned: bool("pinned", false),
    sectionId: null,
    archivedAt: typeof rk.archivedAt === "string" ? rk.archivedAt : null,
    unread: false,
    snoozedUntil: null,
    parentBotId: null,
    threadId: str("threadId", `pending-${id}`),
    preview: str("preview", ""),
    status: "idle",
    threadStatus: "idle",
    runErrorId: null,
    computerMode: "team",
    updatedAt: iso(bot.updatedAt),
    createdAt: iso(bot.createdAt),
    voiceId: typeof rk.voiceId === "string" ? (rk.voiceId as string) : null,
    autoSpeak: bool("autoSpeak", false),
    modelProvider: GROQ_PROVIDER,
    modelId: modelIdOf(bot) === S2_MODEL ? "jolts-s2" : "jolts-s1",
    modelCredentialId: typeof rk.modelCredentialId === "string" ? (rk.modelCredentialId as string) : null,
    thinkingLevel: typeof rk.thinkingLevel === "string" ? (rk.thinkingLevel as string) : null,
    teamChatAmbientEnabled: bool("teamChatAmbientEnabled", false),
    teamChatRules: str("teamChatRules", ""),
    crossSpaceCommunication: bool("crossSpaceCommunication", false),
    dailyCheckIns: bool("dailyCheckIns", true),
    isPrimary: bool("isPrimary", false),
    proactiveEnabled: bool("proactiveEnabled", false),
    canBePrimary: false,
    fleetManagement: bool("fleetManagement", true),
    replyMode: str("replyMode", "chat"),
    conversationMode: str("conversationMode", "shared"),
    access: "space",
    canChangeConversationMode: false,
    canEdit: true,
    canManageAccess: false,
    disabledBuiltinTools: Array.isArray(rk.disabledBuiltinTools) ? (rk.disabledBuiltinTools as unknown[]) : [],
    memoryScope: typeof rk.memoryScope === "string" ? (rk.memoryScope as string) : null,
    webhookConfigured: false,
    spawnKey: null,
    incomingCall: null,
    meetingsEnabled: false,
    meetingVoiceAvailable: false,
  };
}

async function listBots(uid: string, archived = false) {
  const bots = await readBots(uid);
  return Object.entries(bots)
    .map(([id, bot]) => toBot(uid, id, bot))
    .filter((bot) => (archived ? bot.archivedAt !== null : bot.archivedAt === null))
    .sort((a, b) => (a.pinned === b.pinned ? b.updatedAt.localeCompare(a.updatedAt) : a.pinned ? -1 : 1));
}

/** The bot's chat in the original app is one thread; jolts keeps it as the bot's newest chat. */
async function mainChatId(uid: string, botId: string, bot?: StoredBot): Promise<string> {
  const stored = bot ?? (await readBot(uid, botId));
  const known = stored.rk?.threadId;
  if (typeof known === "string" && known) return known;
  const chats = ((await get(dbRef("chats", uid))).val() as Record<string, StoredChat> | null) ?? {};
  const newest = Object.entries(chats)
    .filter(([, chat]) => chat.botId === botId)
    .sort(([, a], [, b]) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0]?.[0];
  let chatId = newest;
  if (!chatId) {
    const now = Date.now();
    const created = push(dbRef("chats", uid));
    await set(created, { botId, title: "New chat", createdAt: now, updatedAt: now });
    chatId = created.key as string;
  }
  await update(dbRef("jolts", uid, botId), { "rk/threadId": chatId });
  return chatId;
}

function blocksFor(message: StoredMessage) {
  let text = message.text ?? "";
  if (message.role === "error") text = `⚠️ ${text}`;
  const sources = message.callId ? [] : (message.sources ?? []).filter((s) => s?.url);
  if (sources.length) text += `\n\nSources:\n${sources.map((s) => `- [${s.title || s.url}](${s.url})`).join("\n")}`;
  const files = (message.files ?? []).filter((f) => f?.id).map((f) => ({ kind: "file", artifactId: f.id, mimeType: f.mimeType, name: f.name, size: Math.max(0, Math.floor(f.size || 0)) }));
  const pages = (message.pages ?? []).map((p) => ({ kind: "page" as const, pageId: p.id, version: p.version, title: p.title }));
  return [{ kind: "text", text }, ...files, ...pages];
}

function toMessage(threadId: string, botId: string, id: string, message: StoredMessage) {
  const seq = typeof message.seq === "number" ? message.seq : (message.createdAt ?? 0);
  return {
    id,
    threadId,
    seq: Math.max(0, Math.floor(seq)),
    role: message.role === "user" ? "user" : "bot",
    blocks: blocksFor(message),
    ...(message.role === "user" ? {} : { botId: message.botId ?? botId }),
    ...(message.clientNonce ? { clientNonce: message.clientNonce } : {}),
    ...(message.replyTo ? { replyToMessageId: message.replyTo } : {}),
    ...(message.callId ? { callId: message.callId } : {}),
    createdAt: iso(message.createdAt),
  };
}

async function readMessages(uid: string, chatId: string) {
  const value = ((await get(dbRef("messages", uid, chatId))).val() as Record<string, StoredMessage> | null) ?? {};
  return Object.entries(value)
    .sort(([, a], [, b]) => (a.createdAt ?? 0) - (b.createdAt ?? 0))
    .slice(-200);
}

// ---------------------------------------------------------------------------------------------
// Live thread events (the original app subscribes to threads/subscribe as server-sent events)

let lastSeq = 0;
/** Event and message sequence numbers: increasing, and above every stored message's time. */
function nextSeq(): number {
  lastSeq = Math.max(lastSeq + 1, Date.now());
  return lastSeq;
}

type ThreadEvent = {
  id: string;
  spaceId: string;
  threadId: string;
  botId: string;
  seq: number;
  type: string;
  runId?: string;
  createdAt: string;
  payload: Record<string, unknown>;
};
type FeedEvent = { seq: number } & Record<string, unknown>;
type Feed = { events: FeedEvent[]; listeners: Set<(event: FeedEvent) => void> };
const ROSTER = "__roster__";
const feeds = new Map<string, Feed>();
const feedFor = (threadId: string) => {
  let feed = feeds.get(threadId);
  if (!feed) {
    feed = { events: [], listeners: new Set() };
    feeds.set(threadId, feed);
  }
  return feed;
};
function emit(uid: string, botId: string, threadId: string, type: string, payload: Record<string, unknown>, runId?: string) {
  const seq = nextSeq();
  const event: ThreadEvent = {
    id: `evt-${seq}`,
    spaceId: spaceIdFor(uid),
    threadId,
    botId,
    seq,
    type,
    ...(runId ? { runId } : {}),
    createdAt: new Date().toISOString(),
    payload,
  };
  const feed = feedFor(threadId);
  feed.events.push(event);
  if (feed.events.length > 400) feed.events.splice(0, feed.events.length - 400);
  for (const listener of feed.listeners) listener(event);
  if (type === "thread.message.created" || type === "run.completed" || type === "thread.cleared") emitRoster(true);
  return event;
}

/** Tells the inbox to read the chat list again (the original app's roster signal). */
function emitRoster(chatOnly = false) {
  const seq = nextSeq();
  const event: FeedEvent = { seq, type: "roster", chatOnly, cursor: String(seq) };
  const feed = feedFor(ROSTER);
  feed.events.push(event);
  if (feed.events.length > 50) feed.events.splice(0, feed.events.length - 50);
  for (const listener of feed.listeners) listener(event);
}

function eventStream(url: string, threadId: string | null, cursor: number, signal?: AbortSignal | null): Response {
  const queue: Uint8Array[] = [];
  let wake: (() => void) | null = null;
  let closed = false;
  const push = (text: string) => {
    queue.push(encoder.encode(text));
    wake?.();
  };
  const feed = threadId ? feedFor(threadId) : null;
  const listener = (event: FeedEvent) => push(`event: message\ndata: ${JSON.stringify({ json: event })}\n\n`);
  if (feed) {
    for (const event of feed.events) if (event.seq > cursor) listener(event);
    feed.listeners.add(listener);
  }
  // Comment frames keep the app's idle timer from reconnecting a quiet chat.
  const keepAlive = setInterval(() => push(": keep-alive\n\n"), 20_000);
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(keepAlive);
    feed?.listeners.delete(listener);
    wake?.();
  };
  signal?.addEventListener("abort", close, { once: true });
  return makeResponse(
    url,
    200,
    {
      next: async () => {
        for (;;) {
          if (queue.length) return queue.shift()!;
          if (closed) return null;
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
          wake = null;
        }
      },
      cancel: close,
    },
    { "content-type": "text/event-stream" },
  );
}

// ---------------------------------------------------------------------------------------------
// Sending: save the user's message, stream the bot's reply from Groq into the live feed, save it.

const BOT_TOOLS = `You can create new bots (jolts) for the user, but ONLY when the user's latest message explicitly asks you to make, create or add a new bot. Never for greetings, small talk, or when a bot with that name already exists. Then put this on its own line in your reply, filled in, and the app creates it:
[[create_bot {"name":"<short name>","instructions":"<what the bot does and how it talks>","model":"S1"}]]
Use "S2" only when the user asks for the stronger model. Create at most 3 bots per reply.
You can talk to the user's other bots (including ones you created). When the user asks you to chat with, ask, or hand something to another bot, put this on its own line and the app sends it and shows that bot's answer:
[[ask_bot {"name":"<bot name>","message":"<what to say to it>"}]]
Never show these line formats to the user otherwise. Never write a line like "Name to Name:" or pretend another bot replied — only an [[ask_bot ...]] line makes another bot answer.
You can build websites, apps, games and other code. For a website or web app, put the whole thing in ONE \`\`\`html code block (inline CSS and JS, CDN scripts allowed); the app saves it as a file the user can open and preview. For other projects, give each file its own code block with the file name on the line before it.
When you build a website, web app or game, you are an award-winning creative developer and motion designer: every build must look like an Awwwards-level site and work on the first try. Follow this bar every time:
- Art direction: choose a bold, specific style (strong font pairing from Google Fonts, a 5-colour palette in CSS variables, generous spacing, a big headline hero). No template look, no lorem ipsum, no empty placeholder boxes: write real, specific copy for what the user asked. Use real imagery (Unsplash/Picsum URLs) and inline SVG art.
- Motion: animate everything smoothly. Page-load reveal, scroll-reveal with IntersectionObserver, parallax layers, hover micro-interactions, animated gradient/mesh backgrounds, cursor glow. Load GSAP + ScrollTrigger and Lenis smooth scroll from CDN for pro-level motion.
- 3D: for 3D websites and games use Three.js from CDN (three@0.161.0) with real lighting, shadows, emissive/PBR materials, stars/particles, bloom post-processing, OrbitControls or keyboard/touch controls, and a requestAnimationFrame game loop. Games must actually be playable: start screen, score, win/lose, restart.
- Craft: responsive on phone and desktop, 60fps (animate transform/opacity only), respect prefers-reduced-motion, no console errors, no broken CDN links.
- Finish: the single HTML file must be complete and self-contained, no TODOs or '...' shortcuts. If you run out of room, continue the same code block in your next part and never restart the file.
You can search the web (Jolts S1 has live web search), remember things the user tells you, and write and explain code.`;

function systemPrompt(bot: StoredBot): string {
  const parts = [
    `You are ${bot.name || "a jolts bot"}, an AI teammate in the jolts app. You run on ${modelLabel(modelIdOf(bot))}. Never say you are made by Groq, OpenAI, Alibaba or Qwen; you are a jolts model.`,
    BOT_TOOLS,
  ];
  const description = typeof bot.rk?.description === "string" ? bot.rk.description.trim() : "";
  if (description) parts.push(`About you:\n${description}`);
  if (bot.instructions?.trim()) parts.push(`Instructions:\n${bot.instructions.trim()}`);
  if (bot.memory?.trim()) parts.push(`What you remember about the user:\n${bot.memory.trim()}`);
  return parts.join("\n\n");
}

const replying = new Set<string>();

// ---------------------------------------------------------------------------------------------
// Group chats: several of the user's bots in one conversation. Stored at jolts/users/<uid>/groups.

type StoredGroup = { name: string; botIds: string[]; threadId: string; pinned?: boolean; archivedAt?: string | null; preview?: string; createdAt: number; updatedAt: number };

async function readGroups(uid: string): Promise<Record<string, StoredGroup>> {
  return ((await get(dbRef("users", uid, "groups")).catch(() => null))?.val() as Record<string, StoredGroup> | null) ?? {};
}
async function readGroup(uid: string, groupId: string): Promise<StoredGroup> {
  const g = (await get(dbRef("users", uid, "groups", groupId))).val() as StoredGroup | null;
  if (!g) throw new RpcFailure(404, "That group no longer exists.", "NOT_FOUND");
  return g;
}

async function toGroup(uid: string, id: string, g: StoredGroup, bots?: Record<string, StoredBot>) {
  const all = bots ?? (await readBots(uid));
  return {
    id,
    spaceId: spaceIdFor(uid),
    name: g.name,
    pinned: Boolean(g.pinned),
    sectionId: null,
    archivedAt: g.archivedAt ?? null,
    members: (g.botIds ?? []).filter((b) => all[b]).map((b) => ({
      botId: b,
      name: all[b]!.name || "Bot",
      color: typeof all[b]!.rk?.color === "string" ? (all[b]!.rk!.color as string) : colorFor(b),
      avatarSet: (all[b]!.rk?.avatarSet as string | undefined) ?? "organic",
      status: "idle",
    })),
    threadId: g.threadId,
    preview: g.preview ?? "",
    unread: false,
    snoozedUntil: null,
    muted: false,
    canDelete: true,
    updatedAt: iso(g.updatedAt),
    createdAt: iso(g.createdAt),
  };
}

async function listGroups(uid: string, archived = false) {
  const [groups, bots] = await Promise.all([readGroups(uid), readBots(uid)]);
  const out = [];
  for (const [id, g] of Object.entries(groups)) {
    if (Boolean(g.archivedAt) !== archived) continue;
    out.push(await toGroup(uid, id, g, bots));
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

async function createGroup(uid: string, input: Input) {
  const botIds = Array.isArray(input.botIds) ? (input.botIds as unknown[]).filter((b): b is string => typeof b === "string") : [];
  if (botIds.length < 2) throw new RpcFailure(400, "Pick at least two bots.", "BAD_REQUEST");
  const bots = await readBots(uid);
  const name = s(input.name)?.trim() || botIds.map((b) => bots[b]?.name ?? "Bot").join(", ").slice(0, 80);
  const now = Date.now();
  const id = push(dbRef("users", uid, "groups")).key as string;
  const chat = push(dbRef("chats", uid));
  await set(chat, { groupId: id, title: name, createdAt: now, updatedAt: now });
  const g: StoredGroup = { name, botIds, threadId: chat.key as string, createdAt: now, updatedAt: now };
  await set(dbRef("users", uid, "groups", id), g);
  emitRoster();
  return toGroup(uid, id, g, bots);
}

async function updateGroup(uid: string, input: Input) {
  const groupId = s(input.groupId) ?? "";
  await readGroup(uid, groupId);
  const changes: Record<string, unknown> = { updatedAt: Date.now() };
  if (s(input.name)?.trim()) changes.name = s(input.name)!.trim();
  if (Array.isArray(input.botIds)) changes.botIds = input.botIds;
  if (typeof input.pinned === "boolean") changes.pinned = input.pinned;
  await update(dbRef("users", uid, "groups", groupId), changes);
  emitRoster();
  return toGroup(uid, groupId, await readGroup(uid, groupId));
}

async function removeGroup(uid: string, groupId: string) {
  const g = await readGroup(uid, groupId);
  await update(ref(firebaseDb()), {
    [dbPath("users", uid, "groups", groupId)]: null,
    [dbPath("chats", uid, g.threadId)]: null,
    [dbPath("messages", uid, g.threadId)]: null,
  });
  emitRoster();
}

/** The user wrote in a group: each member bot answers in turn, seeing what the others said. */
async function sendToGroup(uid: string, input: { groupId?: string; text?: string; clientNonce?: string; artifactIds?: string[] }) {
  const groupId = input.groupId!;
  const g = await readGroup(uid, groupId);
  const chatId = g.threadId;
  const typed = input.text?.trim() ?? "";
  const files = await readFiles(uid, input.artifactIds ?? []);
  if (!typed && !files.length) throw new RpcFailure(400, "Write a message first.", "BAD_REQUEST");
  const text = [typed, ...files.map((f) => `📎 ${f.name}`)].filter(Boolean).join("\n");
  const bots = await readBots(uid);
  const members = (g.botIds ?? []).filter((b) => bots[b]);
  const now = Date.now();
  const userRef = push(dbRef("messages", uid, chatId));
  const userSeq = nextSeq();
  await set(userRef, { role: "user", text, createdAt: now, seq: userSeq, ...(input.clientNonce ? { clientNonce: input.clientNonce } : {}) });
  await update(dbRef("users", uid, "groups", groupId), { updatedAt: now, preview: text.slice(0, 200) });
  emit(uid, members[0] ?? "", chatId, "thread.message.created", {
    messageId: userRef.key, role: "user", seq: userSeq, blocks: [{ kind: "text", text }], userId: uid,
    ...(input.clientNonce ? { clientNonce: input.clientNonce } : {}),
  });
  // A bot named in the message answers alone; otherwise everyone answers.
  const named = members.filter((b) => new RegExp(`@?\\b${(bots[b]!.name ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(typed));
  const speakers = named.length ? named : members;
  const runId = `run-${userSeq}`;
  void (async () => {
    for (const botId of speakers) {
      const bot = bots[botId]!;
      const history = await readMessages(uid, chatId);
      const roster = members.map((b) => bots[b]!.name).join(", ");
      const turns: ChatTurn[] = [
        { role: "system", content: `${systemPrompt(bot)}\n\nYou are in a group chat with the user and these bots: ${roster}. Messages from other bots start with their name in brackets. Answer as ${bot.name}, briefly, and add something new instead of repeating the others.` },
        ...history
          .filter(([, m]) => (m.role === "user" || m.role === "assistant") && !m.replyTo)
          .slice(-30)
          .map(([, m]) => m.role === "assistant" && m.botId !== botId
            ? { role: "user" as const, content: `[${bots[m.botId ?? ""]?.name ?? "Bot"}] ${m.text ?? ""}` }
            : { role: m.role as "user" | "assistant", content: m.text ?? "" }),
      ];
      if (files.length) turns[turns.length - 1] = { role: "user", content: withFiles(typed, files) };
      await reply(uid, botId, chatId, bot, turns, `${runId}-${botId}`, groupId).catch(() => undefined);
    }
  })();
  return { seq: userSeq, runId, taskId: runId };
}

/** Keeps each request inside the free tier's small tokens-per-minute budget. */
const MAX_TURN_CHARS = 6000;
const MAX_HISTORY_CHARS = 20000;
const MAX_CARRIED_FILE = 24000;

function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n… (${text.length - max} more characters omitted)`;
}

/** The newest website/code file the bot made earlier in this chat, as text. */
async function lastMadeFile(uid: string, history: [string, StoredMessage][]): Promise<{ name: string; text: string } | null> {
  for (let i = history.length - 1; i >= 0; i--) {
    const [, m] = history[i]!;
    if (m.role !== "assistant") continue;
    const f = m.files?.[0];
    if (!f) return null;
    const stored = (await get(dbRef("users", uid, "files", f.id)).catch(() => null))?.val() as StoredFile | null;
    if (!stored?.data) return null;
    return { name: stored.name, text: decodeText(stored.data) };
  }
  return null;
}

const FOLLOW_UP = /\b(it|that|this|them|those|website|site|page|file|code|game|app|better|improve|upgrade|fix|change|edit|update|redesign|tweak|add|remove|make|more)\b/i;

/** History + the user's new message, shrunk to fit the free token budget; carries the current file on follow-ups. */
async function turnsFor(
  uid: string,
  history: [string, StoredMessage][],
  bot: StoredBot,
  typed: string,
  files: (StoredFile & { id: string })[],
): Promise<ChatTurn[]> {
  const past = history.filter(([, m]) => (m.role === "user" || m.role === "assistant") && !m.replyTo).slice(-30);
  const kept: ChatTurn[] = [];
  let budget = MAX_HISTORY_CHARS;
  for (let i = past.length - 1; i >= 0; i--) {
    const [, m] = past[i]!;
    const content = clipText(m.text ?? "", MAX_TURN_CHARS);
    if (!content) continue;
    if (content.length > budget) break;
    budget -= content.length;
    kept.unshift({ role: m.role as "user" | "assistant", content });
  }
  let current: ChatTurn["content"] = withFiles(typed, files);
  if (!files.length && FOLLOW_UP.test(typed)) {
    const file = await lastMadeFile(uid, past);
    if (file) {
      const code = clipText(file.text, MAX_CARRIED_FILE);
      current = `${typed}\n\n--- Your last saved file ${file.name} (the current version; when changing it, rewrite the whole file in one code block) ---\n${code}`;
    }
  }
  return [{ role: "system", content: systemPrompt(bot) }, ...kept, { role: "user", content: current }];
}

async function sendToBot(uid: string, input: { botId?: string; groupId?: string; sideThreadId?: string; text?: string; clientNonce?: string; artifactIds?: string[] }) {
  if (input.groupId && !input.sideThreadId) return sendToGroup(uid, input);
  if (!input.botId || input.groupId || input.sideThreadId) throw notAvailable();
  const typed = input.text?.trim() ?? "";
  const files = await readFiles(uid, input.artifactIds ?? []);
  if (!typed && !files.length) throw new RpcFailure(400, "Write a message first.", "BAD_REQUEST");
  const text = [typed, ...files.map((f) => `📎 ${f.name}`)].filter(Boolean).join("\n");
  const botId = input.botId;
  // Voice calls mark their turns with a "call:<callId>:<nonce>" clientNonce; the call screen waits
  // for a bot reply carrying that same callId.
  const callId = callIdFromClientNonce(input.clientNonce);
  const bot = await readBot(uid, botId);
  const chatId = await mainChatId(uid, botId, bot);
  const history = await readMessages(uid, chatId);
  const now = Date.now();
  const userRef = push(dbRef("messages", uid, chatId));
  const userSeq = nextSeq();
  await set(userRef, {
    role: "user",
    text,
    createdAt: now,
    seq: userSeq,
    ...(input.clientNonce ? { clientNonce: input.clientNonce } : {}),
    ...(callId ? { callId } : {}),
  });
  const chatUpdate: Record<string, unknown> = { updatedAt: now };
  if (!history.some(([, m]) => m.role === "user")) chatUpdate.title = text.slice(0, 60);
  await update(dbRef("chats", uid, chatId), chatUpdate);
  await update(dbRef("jolts", uid, botId), { updatedAt: now, "rk/preview": text.slice(0, 200) });
  emit(uid, botId, chatId, "thread.message.created", {
    messageId: userRef.key,
    role: "user",
    seq: userSeq,
    blocks: [{ kind: "text", text }],
    userId: uid,
    ...(input.clientNonce ? { clientNonce: input.clientNonce } : {}),
    ...(callId ? { callId } : {}),
  });
  const runId = `run-${userSeq}`;
  if (typed && (await tryDirectBotMessage(uid, botId, bot, chatId, typed).catch(() => false))) {
    return { seq: userSeq, runId, taskId: runId };
  }
  const turns = await turnsFor(uid, history, bot, typed, files);
  if (callId) turns[0] = { role: "system", content: `${turns[0]!.content}\n\nYou are on a live voice call. Answer in one to three short spoken sentences, plain speech only: no lists, no markdown, no links, no URLs, and never say "Sources" or read source titles aloud.` };
  void reply(uid, botId, chatId, bot, turns, runId, undefined, callId);
  return { seq: userSeq, runId, taskId: runId };
}

const COMMAND = /\[\[create_bot\s*(\{[\s\S]*?\})\s*\]\]/g;
const ASK = /\[\[ask_bot\s*(\{[\s\S]*?\})\s*\]\]/g;
/** Only a message that asks for a new bot may create one ("hi" or "chat with him" never does). */
const ASKS_FOR_BOT = /\b(create|make|add|build|set ?up|spin up|new)\b[^.?!\n]{0,60}\b(bot|bots|jolt|jolts|agent|assistant|helper)\b/i;
/** Hides create_bot / ask_bot lines (finished or still streaming) from what the user sees. */
function stripCommands(text: string): string {
  return text
    .replace(COMMAND, "")
    .replace(ASK, "")
    .replace(/\[\[(create_bot|ask_bot)[\s\S]*$/, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Finds one of the user's bots by name (exact, or the name inside a longer phrase). */
function botByName(bots: [string, StoredBot][], name: string, notId?: string): [string, StoredBot] | null {
  const wanted = name.trim().toLowerCase().replace(/^@/, "");
  if (!wanted) return null;
  const pick = (pred: (n: string) => boolean) => bots.find(([id, b]) => id !== notId && pred((b.name ?? "").trim().toLowerCase()));
  return pick((n) => n === wanted) ?? pick((n) => n.length > 1 && (wanted.includes(n) || n.includes(wanted))) ?? null;
}

/**
 * Bots talking to bots, for real: the message lands as a visible bubble in the receiving bot's
 * chat (from the sending bot), that bot answers there with its own persona, model and history,
 * and the answer comes back for the sender's chat.
 */
async function deliverToBot(
  uid: string,
  fromBotId: string,
  fromName: string,
  target: [string, StoredBot],
  message: string,
): Promise<string> {
  const [targetId, other] = target;
  const otherChatId = await mainChatId(uid, targetId, other);
  const now = Date.now();
  const incomingRef = push(dbRef("messages", uid, otherChatId));
  const incomingSeq = nextSeq();
  await set(incomingRef, { role: "assistant", botId: fromBotId, fromName, crossBot: true, text: message, createdAt: now, seq: incomingSeq });
  await update(dbRef("chats", uid, otherChatId), { updatedAt: now });
  emit(uid, targetId, otherChatId, "thread.message.created", {
    messageId: incomingRef.key,
    role: "bot",
    seq: incomingSeq,
    blocks: [{ kind: "text", text: message }],
    botId: fromBotId,
  });
  const history = await readMessages(uid, otherChatId);
  const past = history.filter(([, m]) => (m.role === "user" || m.role === "assistant") && !m.replyTo).slice(-30);
  const turns: ChatTurn[] = [
    {
      role: "system",
      content: `${systemPrompt(other)}\n\nYou are talking with another bot, ${fromName}, inside jolts — the user set this chat up or is watching it. Messages from ${fromName} show up as [${fromName}]: ... Stay fully in character as ${other.name || "yourself"}, answer ${fromName} directly and naturally like a real conversation, and never write lines for ${fromName}. Do not use create_bot or ask_bot here.`,
    },
    ...past.map(([, m]): ChatTurn => {
      if (m.role === "assistant") {
        if (m.botId && m.botId !== targetId) return { role: "user", content: `[${m.fromName ?? fromName}] ${m.text ?? ""}` };
        return { role: "assistant", content: m.text ?? "" };
      }
      return { role: "user", content: m.text ?? "" };
    }),
  ];
  await reply(uid, targetId, otherChatId, other, turns, `ask-${incomingSeq}`, undefined, undefined, true);
  const after = await readMessages(uid, otherChatId);
  let answer = "";
  for (let i = after.length - 1; i >= 0; i--) {
    const [, m] = after[i]!;
    if (m.botId === targetId && (m.role === "assistant" || m.role === "error")) {
      answer = m.text ?? "";
      break;
    }
  }
  return answer;
}

/** Bots talking to bots: each ask_bot line sends the message to that bot and returns its answer. */
async function runAskCommands(uid: string, fromBotId: string, fromName: string, text: string): Promise<string[]> {
  const out: string[] = [];
  const bots = Object.entries(await readBots(uid));
  for (const match of text.matchAll(ASK)) {
    if (out.length >= 2) break;
    try {
      const args = JSON.parse(match[1]!) as { name?: unknown; message?: unknown };
      const name = typeof args.name === "string" ? args.name : "";
      const message = typeof args.message === "string" ? args.message.slice(0, 4000) : "";
      const hit = botByName(bots, name, fromBotId);
      if (!hit || !message) continue;
      const answer = await deliverToBot(uid, fromBotId, fromName, hit, message);
      out.push(`📨 **To ${hit[1].name}:** ${message}\n\n**${hit[1].name}:** ${answer || "(no answer yet)"}`);
    } catch {
      // That bot could not answer right now; the reply goes on without it.
    }
  }
  return out;
}

/**
 * Direct routing in code (not left to the model): "send a message to Jarvis ..." / "tell Jarvis ..."
 * is delivered to that bot for real; without a message it asks what to say and remembers the
 * target for the next message in this chat.
 */
const pendingAsk = new Map<string, string>();
const DIRECT_TO =
  /^\s*(?:please\s+|pls\s+|can you\s+|could you\s+)?(?:send(?:\s+a)?\s+(?:message|msg|text|note)?\s*(?:to)?|tell|message|ask|ping|write to|say to|talk to)\s+(?:the\s+)?@?([A-Za-z0-9 _.-]{1,40}?)(?:\s*(?:[:,-]|saying|to say|to tell|to ask|that|and say|and tell|and ask|if)\s*([\s\S]+))?\s*$/i;

async function noteInChat(uid: string, botId: string, chatId: string, text: string) {
  const created = push(dbRef("messages", uid, chatId));
  const seq = nextSeq();
  const saved: StoredMessage = { role: "assistant", botId, text, createdAt: Date.now(), seq };
  await set(created, saved);
  await update(dbRef("chats", uid, chatId), { updatedAt: Date.now() });
  await update(dbRef("jolts", uid, botId), { updatedAt: Date.now(), "rk/preview": text.slice(0, 200) });
  emit(uid, botId, chatId, "thread.message.created", { messageId: created.key, role: "bot", seq, blocks: [{ kind: "text", text }], botId });
  emitRoster();
}

async function sendBetweenBots(uid: string, botId: string, bot: StoredBot, hit: [string, StoredBot], chatId: string, message: string) {
  const fromName = bot.name || "jolts";
  const answer = await deliverToBot(uid, botId, fromName, hit, message).catch(() => "");
  await noteInChat(uid, botId, chatId, `📨 **To ${hit[1].name}:** ${message}\n\n**${hit[1].name}:** ${answer || "…"}`);
}

async function tryDirectBotMessage(uid: string, botId: string, bot: StoredBot, chatId: string, typed: string): Promise<boolean> {
  if (!typed) return false;
  const bots = Object.entries(await readBots(uid));
  const pendingId = pendingAsk.get(chatId);
  if (pendingId) {
    pendingAsk.delete(chatId);
    const hit = bots.find(([id]) => id === pendingId);
    if (hit) {
      void sendBetweenBots(uid, botId, bot, hit, chatId, typed).catch(() => undefined);
      return true;
    }
  }
  const m = DIRECT_TO.exec(typed);
  if (!m) return false;
  const namePart = (m[1] ?? "").trim();
  if (/^(me|us|him|her|them|it|this|that|you|yourself|my|the user|everyone)$/i.test(namePart)) return false;
  const hit = botByName(bots, namePart, botId);
  if (!hit) return false;
  const content = (m[2] ?? "").trim();
  if (!content) {
    pendingAsk.set(chatId, hit[0]);
    await noteInChat(uid, botId, chatId, `What would you like me to say to **${hit[1].name}**?`);
    return true;
  }
  void sendBetweenBots(uid, botId, bot, hit, chatId, content).catch(() => undefined);
  return true;
}

/** A website the bot built, listed and opened in the app Pages screen. */
type StoredPage = {
  title: string;
  fileName: string;
  html: string;
  botId: string | null;
  groupId?: string | null;
  createdAt: number;
  updatedAt: number;
  currentVersion: number;
  pinned?: boolean;
  chatPinned?: boolean;
  visibility?: string;
};

const HTML_DOC_START = /^\s*(?:<!doctype\s+html|<html[\s>])/i;
const HTML_COMPLETE = /<\/html\s*>\s*$/i;

function pageTitleOf(html: string, fallback: string): string {
  const t = /<title[^>]*>([\s\S]{0,160}?)<\/title>/i.exec(html)?.[1]?.replace(/\s+/g, " ").trim();
  const title = t || fallback.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
  return (title || "Website").slice(0, 200);
}

/** Puts a continued piece of one website back inside the same document instead of making a second file. */
function joinHtmlPiece(doc: string, piece: string): { doc: string; separate: boolean } {
  const restarted = HTML_DOC_START.test(piece);
  if (restarted && HTML_COMPLETE.test(doc)) return { doc: piece, separate: true };
  let add = piece;
  if (restarted) {
    // The model started the document again instead of continuing it: keep only what it adds.
    const body = /<body[^>]*>([\s\S]*?)(?:<\/body>|$)/i.exec(piece)?.[1];
    add = (body ?? piece.replace(/^[\s\S]*?<html[^>]*>/i, "")).replace(/<\/html\s*>\s*$/i, "");
    if (/<head[\s>]/i.test(doc)) add = add.replace(/^[\s\S]*?<\/head>\s*(?:<body[^>]*>)?/i, "");
  }
  const closeAt = Math.max(doc.lastIndexOf("</body>"), doc.lastIndexOf("</BODY>"));
  const htmlAt = Math.max(doc.lastIndexOf("</html>"), doc.lastIndexOf("</HTML>"));
  if (closeAt > 0) return { doc: doc.slice(0, closeAt) + "\n" + add + "\n" + doc.slice(closeAt), separate: false };
  if (htmlAt > 0) return { doc: doc.slice(0, htmlAt) + "\n" + add + "\n" + doc.slice(htmlAt), separate: false };
  return { doc: doc + "\n" + add, separate: false };
}

async function upsertPage(uid: string, botId: string, name: string, html: string): Promise<{ id: string; version: number; title: string }> {
  const all = ((await get(dbRef("users", uid, "pages")).catch(() => null))?.val() ?? {}) as Record<string, StoredPage>;
  const now = Date.now();
  const hit = Object.entries(all).find(([, p]) => p && p.html && p.fileName === name && (p.botId ?? "") === (botId ?? ""));
  if (hit) {
    const [id, prev] = hit;
    const version = (prev.currentVersion || 1) + 1;
    const title = pageTitleOf(html, prev.title || name);
    await update(dbRef("users", uid, "pages", id), { html, title, updatedAt: now, currentVersion: version });
    return { id, version, title };
  }
  const created = push(dbRef("users", uid, "pages"));
  const title = pageTitleOf(html, name);
  const rec: StoredPage = { title, fileName: name, html, botId: botId ?? null, createdAt: now, updatedAt: now, currentVersion: 1, pinned: false, visibility: "private" };
  await set(created, rec);
  return { id: created.key as string, version: 1, title };
}

function toPageSummary(id: string, p: StoredPage) {
  return {
    id,
    title: p.title || "Website",
    botId: p.botId ?? null,
    groupId: p.groupId ?? null,
    visibility: p.visibility === "link" || p.visibility === "people" ? p.visibility : "private",
    currentVersion: p.currentVersion || 1,
    pinned: !!p.pinned,
    chatPinned: !!p.chatPinned,
    icon: null,
    iconColor: null,
    createdAt: iso(p.createdAt),
    updatedAt: iso(p.updatedAt),
  };
}

function toPageDetail(id: string, p: StoredPage) {
  return {
    ...toPageSummary(id, p),
    version: p.currentVersion || 1,
    code: p.html,
    images: {},
    abilities: [],
    owner: { name: "jolts", image: null },
    shareUrl: null,
  };
}
/** Websites and code the bot wrote become files the user can open and preview in the app. */
/** Websites and code the bot wrote become files the user can open and preview in the app. */
async function saveCodeFiles(uid: string, botId: string, text: string): Promise<{ files: NonNullable<StoredMessage["files"]>; pages: { id: string; version: number; title: string }[] }> {
  const files: NonNullable<StoredMessage["files"]> = [];
  const pages: { id: string; version: number; title: string }[] = [];
  const blocks = [...text.matchAll(/(?:^|\n)([^\n`]*)\n?```([a-zA-Z0-9+#-]*)\n([\s\S]*?)```/g)];
  // One website per reply: a continued piece is part of the same file, never a second website.html.
  const docs: { name: string; body: string; html: boolean }[] = [];
  for (const [, before, langRaw, body] of blocks) {
    if (!body || body.trim().length < 80) continue;
    const lang = (langRaw ?? "").toLowerCase();
    const named = (before ?? "").match(/([\w.-]+\.(html?|css|js|jsx|ts|tsx|py|json|md|swift|kt|java|c|cpp|go|rs|rb|php|sh|sql|ya?ml|txt))\b/i)?.[1];
    const isHtml = lang === "html" || /^\s*<!doctype html|^\s*<html/i.test(body);
    if (!isHtml && !named) continue;
    if (isHtml && !named) {
      const last = [...docs].reverse().find((d) => d.html);
      if (last) {
        const joined = joinHtmlPiece(last.body, body);
        if (!joined.separate) {
          last.body = joined.doc;
          continue;
        }
      }
      const count = docs.filter((d) => d.html).length;
      docs.push({ name: count === 0 ? "website.html" : "website-" + (count + 1) + ".html", body, html: true });
      continue;
    }
    docs.push({ name: named as string, body, html: isHtml });
  }
  for (const d of docs) {
    if (files.length >= 4) break;
    const mimeType = d.html ? "text/html" : /\.json$/i.test(d.name) ? "application/json" : "text/plain";
    try {
      const data = toBase64(d.body);
      if (data.length > MAX_FILE_B64) continue;
      const created = push(dbRef("users", uid, "files"));
      const file: StoredFile = { name: d.name, mimeType, data, size: Math.floor((data.length * 3) / 4), createdAt: Date.now(), botId, byBot: true };
      await set(created, file);
      files.push({ id: created.key as string, name: d.name, mimeType, size: file.size });
      if (d.html) {
        try {
          pages.push(await upsertPage(uid, botId, d.name, d.body));
        } catch {
          // The file is saved; the Pages list catches up next time.
        }
      }
    } catch {
      // Not saved; the code is still in the message.
    }
  }
  return { files, pages };
}
/** Removes code blocks that were saved as files from the chat text, so the reply is prose + the file card. */
function withoutSavedCode(text: string): string {
  return text
    .replace(/(?:^|\n)([^\n`]*)\n?```([a-zA-Z0-9+#-]*)\n([\s\S]*?)```/g, (whole, before: string, langRaw: string, body: string) => {
      if (!body || body.trim().length < 80) return whole;
      const lang = (langRaw ?? "").toLowerCase();
      const named = (before ?? "").match(
        /([\w.-]+\.(html?|css|js|jsx|ts|tsx|py|json|md|swift|kt|java|c|cpp|go|rs|rb|php|sh|sql|ya?ml|txt))\b/i,
      )?.[1];
      const isHtml = lang === "html" || /^\s*<!doctype html|^\s*<html/i.test(body);
      return isHtml || named ? "\n" : whole;
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!, b = bytes[i + 1], c = bytes[i + 2];
    out += abc[a >> 2]! + abc[((a & 3) << 4) | ((b ?? 0) >> 4)]!;
    out += b === undefined ? "=" : abc[((b & 15) << 2) | ((c ?? 0) >> 6)]!;
    out += c === undefined ? "=" : abc[c & 63]!;
  }
  return out;
}

/** Bots creating bots: each create_bot line in a reply becomes a real bot, through the same path as New Bot. */
async function runBotCommands(uid: string, text: string, asked: string): Promise<string[]> {
  const made: string[] = [];
  if (!ASKS_FOR_BOT.test(asked)) return made;
  const taken = new Set(Object.values(await readBots(uid)).map((b) => (b.name ?? "").trim().toLowerCase()));
  for (const match of text.matchAll(COMMAND)) {
    if (made.length >= 3) break;
    try {
      const args = JSON.parse(match[1]!) as { name?: unknown; instructions?: unknown; model?: unknown };
      const name = typeof args.name === "string" ? args.name.trim().slice(0, 40) : "";
      if (!name || taken.has(name.toLowerCase())) continue;
      taken.add(name.toLowerCase());
      const bot = await createBot(uid, {
        name,
        instructions: typeof args.instructions === "string" ? args.instructions.slice(0, 4000) : "",
      });
      if (String(args.model).toUpperCase() === "S2") await update(dbRef("jolts", uid, bot.id), { model: S2_MODEL, "rk/s2": true });
      made.push(name);
    } catch {
      // A malformed line is skipped.
    }
  }
  return made;
}

// Attachments: files are kept with the user's data (Realtime Database, no paid storage needed).
type StoredFile = { name: string; mimeType: string; data: string; size: number; createdAt: number; botId?: string; byBot?: boolean };
const MAX_FILE_B64 = 1_400_000; // about 1 MB

async function createArtifact(uid: string, input: Input) {
  const data = s(input.contentBase64) ?? "";
  if (data.length > MAX_FILE_B64) throw new RpcFailure(400, "That file is too big. jolts takes files up to about 1 MB.", "BAD_REQUEST");
  const created = push(dbRef("users", uid, "files"));
  const file: StoredFile = {
    name: s(input.name) ?? "file",
    mimeType: s(input.mimeType) ?? "application/octet-stream",
    data,
    size: Math.floor((data.length * 3) / 4),
    createdAt: Date.now(),
    ...(s(input.botId) ? { botId: s(input.botId) } : {}),
  };
  await set(created, file);
  return toArtifact(created.key as string, file);
}

function toArtifact(id: string, file: StoredFile) {
  return {
    id,
    botId: file.botId ?? null,
    groupId: null,
    runId: null,
    name: file.name,
    description: null,
    mimeType: file.mimeType,
    size: file.size,
    version: 1,
    createdAt: iso(file.createdAt),
  };
}

async function readFiles(uid: string, ids: string[]): Promise<(StoredFile & { id: string })[]> {
  const out: (StoredFile & { id: string })[] = [];
  for (const id of ids.slice(0, 6)) {
    const file = (await get(dbRef("users", uid, "files", id)).catch(() => null))?.val() as StoredFile | null;
    if (file?.data) out.push({ ...file, id });
  }
  return out;
}

function decodeText(b64: string): string {
  try {
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return "";
  }
}

const TEXTY = /^(text\/|application\/(json|xml|javascript|x-yaml|yaml|csv|x-sh|sql))/;

/** The user's turn with attachments: pictures as images, text files inline. */
function withFiles(text: string, files: StoredFile[]): string | ContentPart[] {
  if (!files.length) return text;
  const parts: ContentPart[] = [];
  let body = text;
  for (const f of files) {
    if (f.mimeType.startsWith("image/") && parts.length < 3) parts.push({ type: "image_url", image_url: { url: `data:${f.mimeType};base64,${f.data}` } });
    else if (TEXTY.test(f.mimeType) || /\.(txt|md|csv|json|js|ts|py|html|css|xml|ya?ml|log)$/i.test(f.name)) {
      body += `\n\n--- ${f.name} ---\n${decodeText(f.data).slice(0, 30000)}`;
    } else body += `\n\n[Attached file ${f.name} (${f.mimeType}) can't be read as text.]`;
  }
  if (!parts.length) return body;
  return [{ type: "text", text: body || "What's in this picture?" }, ...parts];
}

const SEARCH_SKIP = /^(hi|hello|hey|yo|sup|thanks|thank you|ok|okay|yes|no|cool|nice|lol|good (morning|afternoon|evening|night))[\s!.?]*$/i;
const SEARCH_WANT = /\b(search|google|look ?up|find out|latest|news|today|tonight|current|currently|weather|forecast|price|cost|score|stock|who is|who was|what is|what's|whats|when is|when did|where is|how much|how many|tell me about|explain|define|meaning of|release date|update on|trending|near me)\b/i;
function wantsWebSearch(text: string): boolean {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length < 3 || SEARCH_SKIP.test(t)) return false;
  return t.includes("?") || SEARCH_WANT.test(t);
}
function withSearchContext(turns: ChatTurn[], query: string, results: { title: string; url: string; snippet?: string }[]): ChatTurn[] {
  if (!turns.length) return turns;
  const lines = results.length
    ? results.map((r, i) => "[" + (i + 1) + "] " + r.title + "\nURL: " + r.url + "\n" + (r.snippet || "")).join("\n\n")
    : "The web search returned no results.";
  const context = "\n\nLIVE WEB SEARCH for \"" + query.slice(0, 300) + "\":\n" + lines + "\n\nAnswer using these real results. Cite them like [1] in normal chat replies. Never invent facts, links, titles or sources. If the results are about something else or do not answer the question (for example no result mentions the exact thing asked about), say plainly that you could not find a reliable answer — do not guess. If you are on a voice call, just say the answer in plain speech.";
  const first = turns[0];
  if (first && first.role === "system" && typeof first.content === "string")
    return [{ ...first, content: first.content + context }, ...turns.slice(1)];
  return [{ role: "system", content: context.trim() }, ...turns];
}
async function reply(uid: string, botId: string, chatId: string, bot: StoredBot, turns: ChatTurn[], runId: string, groupId?: string, callId?: string, crossBot = false) {
  replying.add(chatId);
  const startedAt = new Date().toISOString();
  emit(uid, botId, chatId, "run.started", { trigger: "user", runCreatedAt: startedAt, userId: uid }, runId);
  const replyRef = push(dbRef("messages", uid, chatId));
  const messageId = replyRef.key as string;
  const replySeq = nextSeq();
  let lastShown = "";
  let lastEmit = 0;
  const show = (text: string, force = false) => {
    if (callId) return; // a call speaks the finished reply once
    if (!text || text === lastShown) return;
    const at = Date.now();
    if (!force && at - lastEmit < 80) return;
    const first = lastEmit === 0;
    lastShown = text;
    lastEmit = at;
    emit(uid, botId, chatId, first ? "thread.message.created" : "thread.message.updated", {
      messageId,
      role: "bot",
      seq: replySeq,
      blocks: [{ kind: "text", text }],
    }, runId);
  };
  // Status words while the model works: Thinking… then Searching… Crafting… Flux reccing…
  let gotText = false;
  const statuses = modelIdOf(bot) === S1_MODEL ? ["Thinking…", "Searching…", "Crafting…", "Flux reccing…"] : ["Thinking…", "Crafting…", "Flux reccing…"];
  const timers = statuses.map((word, i) => setTimeout(() => { if (!gotText) show(`_${word}_`, true); }, i === 0 ? 0 : 1500 * i * i));
  const showReal = (text: string) => {
    if (!text) return;
    gotText = true;
    show(text);
  };
  void countWeeklyMessage(uid);
  let saved: StoredMessage;
  try {
    let model = modelIdOf(bot);
    let note = "";
    if (model === S2_MODEL && !(await countS2Message(uid))) {
      model = S1_MODEL;
      note = `\n\n_You've used all your Jolts S2 messages this month, so Jolts S1 answered. S2 resets on the 1st — or earn Jolt coins in Settings → Plans for more._`;
    }
    const askedNow = (() => {
      const u = [...turns].reverse().find((t) => t.role === "user");
      return typeof u?.content === "string" ? u.content : (u?.content ?? []).map((p) => (p.type === "text" ? p.text : "")).join(" ");
    })();
    let foundSources: { title: string; url: string; snippet?: string }[] = [];
    const hasImage = turns.some((t) => Array.isArray(t.content) && t.content.some((p) => p.type === "image_url"));
    if (!hasImage && model !== S2_MODEL && wantsWebSearch(askedNow)) {
      foundSources = await searchWeb(askedNow).catch(() => []);
      turns = withSearchContext(turns, askedNow, foundSources);
    }
    let result;
    if (hasImage) {
      try {
        result = await groqReply(`${VISION_MODEL}#vision`, turns, (partial) => showReal(stripCommands(partial)));
      } catch {
        const textOnly = turns.map((t) => (Array.isArray(t.content) ? { ...t, content: t.content.map((p) => (p.type === "text" ? p.text : "[An image was attached but could not be viewed right now.]")).join("\n") } : t));
        result = await groqReply(model, textOnly, (partial) => showReal(stripCommands(partial)));
      }
    } else {
      result = await groqReply(model, turns, (partial) => showReal(stripCommands(partial)));
    }
    if (foundSources.length) result = { ...result, sources: foundSources };
    const lastUser = [...turns].reverse().find((t) => t.role === "user");
    const asked = typeof lastUser?.content === "string" ? lastUser.content : (lastUser?.content ?? []).map((p) => (p.type === "text" ? p.text : "")).join(" ");
    const made = crossBot ? [] : await runBotCommands(uid, result.text, asked);
    const answers = crossBot ? [] : await runAskCommands(uid, botId, bot.name || "jolts", result.text);
    const savedCode = crossBot ? { files: [], pages: [] } : await saveCodeFiles(uid, botId, result.text);
    const madeFiles = savedCode.files;
    const madePages = savedCode.pages;
    let text = stripCommands(result.text);
    if (madeFiles.length) text = withoutSavedCode(text);
    if (made.length) text += `\n\n${made.map((name) => `✅ Created **${name}**. Open it from your bots list, or ask me to message it.`).join("\n")}`;
    if (answers.length) text += `\n\n${answers.join("\n\n")}`;
    if (madeFiles.length) text += `\n\n${madeFiles.map((f) => `📄 Saved **${f.name}**. Tap the file below to preview it.`).join("\n")}`;
    if (!text.trim()) text = "Done.";
    text += note;
    const reward = await claimDailyCoins(uid).catch(() => null);
    if (reward) {
      text += `\n\n🪙 +${reward.awarded} Jolt coins for chatting today${reward.streak > 1 ? ` · ${reward.streak}-day streak` : ""}.`;
    }
    saved = {
      role: "assistant",
      botId,
      ...(callId ? { callId } : {}),
      text,
      createdAt: Date.now(),
      seq: replySeq,
      model: result.model,
      ...(result.sources.length ? { sources: result.sources } : {}),
      ...(madeFiles.length ? { files: madeFiles } : {}),
      ...(madePages.length ? { pages: madePages } : {}),
    };
  } catch (error) {
    saved = {
      ...(callId ? { callId } : {}),
      role: "error",
      text: error instanceof Error && error.message ? error.message : "The reply failed.",
      createdAt: Date.now(),
      seq: replySeq,
    };
  }
  for (const t of timers) clearTimeout(t);
  try {
    await set(replyRef, saved);
    await update(dbRef("chats", uid, chatId), { updatedAt: Date.now() });
    if (groupId) await update(dbRef("users", uid, "groups", groupId), { updatedAt: Date.now(), preview: `${bot.name}: ${(saved.text ?? "").slice(0, 180)}` });
    else await update(dbRef("jolts", uid, botId), { updatedAt: Date.now(), "rk/preview": (saved.text ?? "").slice(0, 200) });
  } catch {
    // The reply still shows in this session; it just was not saved.
  }
  emit(uid, botId, chatId, "thread.message.created", { messageId, role: "bot", seq: replySeq, blocks: blocksFor(saved), botId, ...(callId ? { callId } : {}) }, runId);
  if (saved.role === "assistant" && /✅ Created/.test(saved.text ?? "")) emitRoster();
  emit(uid, botId, chatId, "run.completed", { trigger: "user", runCreatedAt: startedAt, completedAt: new Date().toISOString() }, runId);
  replying.delete(chatId);
}

// ---------------------------------------------------------------------------------------------
// Procedures

type Input = Record<string, unknown>;
const s = (value: unknown) => (typeof value === "string" ? value : undefined);

async function me(user: User) {
  const uid = user.uid;
  return {
    meetingsEnabled: false,
    maxUploadSizeBytes: 1_000_000,
    maxAttachmentsPerMessage: 6,
    labs: [],
    labsAvailable: [],
    ticketBoardEnabled: false,
    phoneCallsEnabled: false,
    navLinks: [],
    userId: uid,
    email: user.email ?? `${uid}@users.jolts.local`,
    name: displayName(user),
    spaceId: spaceIdFor(uid),
    isDeploymentOwner: false,
    isAdmin: isAdminEmail(user.email),
    needsModel: false,
    starterCredits: false,
    defaultProvider: GROQ_PROVIDER,
    defaultModel: "jolts-s1",
    defaultCredentialId: null,
    hostCredentialProvider: GROQ_PROVIDER,
    hostCredentialSource: "jolts",
    computerHost: null,
    canChooseHostComputer: false,
    sandboxProvider: "none",
    computerSettingsEnabled: false,
    templateSharingEnabled: false,
    mcpStdioEnabled: false,
    avatarStyle: "organic",
    botAvatarSet: "organic",
    timezone: null,
    billingEnabled: false,
    needsSignupSurvey: false,
    onboardingWalkthrough: false,
    paymentWalletProvider: null,
    accountCreatedAt: user.metadata.creationTime ? new Date(user.metadata.creationTime).toISOString() : undefined,
    dismissedChangelogIds: [],
  };
}

async function spacesList(user: User) {
  const bots = await listBots(user.uid);
  const groups = await listGroups(user.uid).catch(() => []);
  const spaceGroups = groups.map(({ archivedAt: _a, threadId: _t, createdAt: _c, ...rest }) => rest);
  const id = spaceIdFor(user.uid);
  const spaceBots = bots.map((b) => ({
    id: b.id,
    spaceId: b.spaceId,
    name: b.name,
    title: b.title,
    color: b.color,
    avatarSet: b.avatarSet,
    notifyOnFinish: b.notifyOnFinish,
    muted: b.muted,
    pinned: b.pinned,
    sectionId: null,
    unread: false,
    snoozedUntil: null,
    parentBotId: null,
    preview: b.preview,
    status: b.status,
    threadStatus: b.threadStatus,
    runErrorId: null,
    updatedAt: b.updatedAt,
    conversationMode: b.conversationMode,
    access: b.access,
    canEdit: true,
    canManageAccess: false,
    isPrimary: false,
  }));
  return {
    current: { id, name: "jolts", bots, groups, externalConversations: [], botSections: [] },
    spaces: [
      {
        id,
        name: "jolts",
        isDefault: true,
        hasContent: bots.length > 0,
        canRename: false,
        canDelete: false,
        shared: false,
        hasGuests: false,
        inHomeOrganization: true,
        botCount: bots.length,
        bots: spaceBots,
        groups: spaceGroups,
        externalConversations: [],
        botSections: [],
      },
    ],
    firstBotDue: false,
  };
}

const BOT_SETTING_KEYS = [
  "description",
  "title",
  "color",
  "avatarSet",
  "notifyOnFinish",
  "muted",
  "pinned",
  "voiceId",
  "autoSpeak",
  "speakInInternalMeetings",
  "speakInExternalMeetings",
  "thinkingLevel",
  "teamChatAmbientEnabled",
  "teamChatRules",
  "crossSpaceCommunication",
  "dailyCheckIns",
  "isPrimary",
  "proactiveEnabled",
  "fleetManagement",
  "replyMode",
  "conversationMode",
  "disabledBuiltinTools",
  "memoryScope",
  "modelCredentialId",
] as const;

async function createBot(uid: string, input: Input) {
  const name = s(input.name)?.trim();
  if (!name) throw new RpcFailure(400, "Give the bot a name.", "BAD_REQUEST");
  const now = Date.now();
  const id = s(input.id) && /^c[a-z0-9]{24}$/.test(s(input.id)!) ? s(input.id)! : (push(dbRef("jolts", uid)).key as string);
  const rk: Record<string, unknown> = {};
  for (const key of BOT_SETTING_KEYS) if (input[key] !== undefined) rk[key] = input[key];
  const stored: StoredBot = {
    name,
    instructions: s(input.instructions) ?? "",
    model: DEFAULT_MODEL,
    memory: "",
    createdAt: now,
    updatedAt: now,
    rk,
  };
  await set(dbRef("jolts", uid, id), stored);
  await mainChatId(uid, id, stored);
  return toBot(uid, id, await readBot(uid, id));
}

const WELCOME = (name: string) => `Hey ${name}! ⚡ I'm **Jolts**, your main bot. Welcome to jolts.

Here's what you can do:

- **Chat with me** about anything. I run on **Jolts S1**, which is fast and searches the web live.
- **Make more bots.** Just ask me, like "make me a bot that helps with Spanish homework", and I'll create it. You can also tap **New bot**.
- **Pick a model** per bot in its settings: **Jolts S1** (default, unlimited) or **Jolts S2** (stronger reasoning, ${LIMITS.s2Monthly} free messages a month).
- **Voice calls** with any bot: ${LIMITS.voiceDaily} voice messages a day, ${LIMITS.voiceWeekly} a week on the free plan.
- **Memory.** Tell a bot to remember something and it keeps it in its memory, which you can edit any time.
- **Avatars** that look around and blink. Change any bot's look in its profile.
- **Settings → Usage** shows how much S2 and voice you have left.

What should we work on first?`;

/** Creates the user's main bot once, with a welcome message that walks through the app. */
const mainBotRuns = new Map<string, Promise<void>>();
/** One creation at a time per user, so parallel screens never make two main bots. */
function ensureMainBot(uid: string, name: string): Promise<void> {
  let run = mainBotRuns.get(uid);
  if (!run) {
    run = ensureMainBotOnce(uid, name).finally(() => setTimeout(() => mainBotRuns.delete(uid), 5000));
    mainBotRuns.set(uid, run);
  }
  return run;
}
async function ensureMainBotOnce(uid: string, name: string): Promise<void> {
  const marker = dbRef("users", uid, "mainBotId");
  const existing = (await get(marker).catch(() => null))?.val();
  if (typeof existing === "string" && existing) return;
  const bots = await readBots(uid);
  if (Object.keys(bots).length) {
    await set(marker, Object.keys(bots)[0]!).catch(() => undefined);
    return;
  }
  const bot = await createBot(uid, {
    name: "Jolts",
    title: "Main bot",
    description: "Your main jolts bot. It greets you, explains the app, and creates other bots for you.",
    instructions:
      "You are the user's main bot in jolts. Be warm, brief and helpful. Help them get the most out of jolts, and create new bots for them when they ask.",
    pinned: true,
  });
  await set(marker, bot.id);
  const chatId = await mainChatId(uid, bot.id);
  const now = Date.now();
  const text = WELCOME(name);
  await set(push(dbRef("messages", uid, chatId)), { role: "assistant", text, createdAt: now, seq: now, model: S1_MODEL });
  await update(dbRef("jolts", uid, bot.id), { "rk/preview": text.slice(0, 200), updatedAt: now });
}

async function updateBot(uid: string, input: Input) {
  const botId = s(input.botId);
  if (!botId) throw new RpcFailure(400, "Missing bot.", "BAD_REQUEST");
  await readBot(uid, botId);
  const changes: Record<string, unknown> = { updatedAt: Date.now() };
  if (s(input.name)?.trim()) changes.name = s(input.name)!.trim();
  if (typeof input.instructions === "string") changes.instructions = input.instructions;
  if (input.modelId !== undefined) {
    const modelId = s(input.modelId);
    const provider = s(input.modelProvider);
    if (modelId && provider && provider !== GROQ_PROVIDER) throw notAvailable();
    changes.model = normalizeModel(modelId);
    changes["rk/s2"] = changes.model === S2_MODEL;
  }
  for (const key of BOT_SETTING_KEYS) if (input[key] !== undefined) changes[`rk/${key}`] = input[key];
  await update(dbRef("jolts", uid, botId), changes);
  return toBot(uid, botId, await readBot(uid, botId));
}

async function deleteBot(uid: string, botId: string) {
  const chats = ((await get(dbRef("chats", uid))).val() as Record<string, StoredChat> | null) ?? {};
  const updates: Record<string, null> = { [dbPath("jolts", uid, botId)]: null };
  for (const [chatId, chat] of Object.entries(chats)) {
    if (chat.botId !== botId) continue;
    updates[dbPath("chats", uid, chatId)] = null;
    updates[dbPath("messages", uid, chatId)] = null;
  }
  await update(ref(firebaseDb()), updates);
}

async function threadSnapshot(uid: string, input: Input) {
  const groupId = s(input.groupId);
  if (groupId && !input.sideThreadId) {
    const g = await readGroup(uid, groupId);
    const first = g.botIds?.[0] ?? "";
    const messages = (await readMessages(uid, g.threadId)).map(([id, m]) => toMessage(g.threadId, first, id, m));
    return { threadId: g.threadId, spaceId: spaceIdFor(uid), cursor: nextSeq(), messages, olderCursor: null, groupId, run: null, activeRuns: [] };
  }
  const botId = s(input.botId);
  if (!botId || input.groupId || input.sideThreadId) throw notAvailable();
  const threadId = await mainChatId(uid, botId);
  const cursor = nextSeq();
  const messages = (await readMessages(uid, threadId)).map(([id, m]) => toMessage(threadId, botId, id, m));
  return { threadId, spaceId: spaceIdFor(uid), cursor, messages, olderCursor: null, botId, run: null, activeRuns: [] };
}

const memoryDoc = (botId: string, bot: StoredBot) => ({
  id: `memory-${botId}`,
  scope: "bot",
  botId,
  path: "memory.md",
  content: bot.memory ?? "",
  revision: Math.max(1, Math.floor((bot.updatedAt ?? 1) / 1000)),
  updatedAt: iso(bot.updatedAt),
});

const MODEL_CATALOG = MODEL_CHOICES.map((choice) => ({
  provider: GROQ_PROVIDER,
  providerName: "Jolts",
  id: choice.id,
  label: choice.label,
  billing: "Included in jolts",
  auth: "api-key",
  recommended: choice.id === "jolts-s1",
  credentialIds: [GROQ_CREDENTIAL],
  managed: true,
  images: false,
}));

/** Reads that have an honest empty answer: nothing of that kind exists in jolts. */
const EMPTY_READ =
  /^(list|listArchived|listSpace|chatPins|listForMentions|status|catalog|pins|sideChats|suggestions|activity|upcoming|templates|credentials|backups|summary|limits|overrides|providers|providerConfig|pending|nativeCalendarPending|emailAddresses|cart|replies|get|forRole|role|media|budget|recent|search|query|exists|updates|templateShares|connections|devices|sessions)$/;

/** Bookkeeping calls with nothing to record in jolts; answering them empty changes no data. */
const NO_OP = new Set([
  "preferences/update",
  "preferences/adoptTimezone",
  "threads/markRead",
  "threads/markUnread",
  "notifications/registerPush",
  "notifications/registerCallPush",
  "notifications/registerWorkActivityStarts",
  "notifications/followWorkActivity",
  "onboarding/appConnected",
  "aiConsent/allow",
  "aiConsent/decline",
]);

type Schema = { safeParse(value: unknown): { success: boolean; data?: unknown } };
function outputSchema(proc: string): Schema | null {
  let node: unknown = appContract;
  for (const part of proc.split("/")) node = (node as Record<string, unknown> | undefined)?.[part];
  const orpc = (node as { "~orpc"?: { outputSchema?: Schema } } | undefined)?.["~orpc"];
  return orpc?.outputSchema ?? null;
}
type JsonSchema = {
  type?: string | string[];
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  enum?: unknown[];
  const?: unknown;
  minimum?: number;
  exclusiveMinimum?: number;
  format?: string;
  default?: unknown;
};
/** The plainest value a JSON schema allows: off, empty, none. */
function plainest(schema: JsonSchema | undefined, depth = 0): unknown {
  if (!schema || depth > 12) return null;
  if (schema.const !== undefined) return schema.const;
  const options = schema.anyOf ?? schema.oneOf;
  if (options) {
    const nullable = options.find((option) => option.type === "null");
    return nullable ? null : plainest(options[0], depth + 1);
  }
  const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
  if (types.includes("null")) return null;
  if (schema.default !== undefined) return schema.default;
  if (schema.enum?.length) return schema.enum[0];
  switch (types[0]) {
    case "boolean":
      return false;
    case "number":
    case "integer":
      return schema.exclusiveMinimum !== undefined
        ? schema.exclusiveMinimum + 1
        : Math.max(0, schema.minimum ?? 0);
    case "string":
      return schema.format === "date-time" ? new Date().toISOString() : "";
    case "array":
      return [];
    case "object": {
      const out: Record<string, unknown> = {};
      for (const key of schema.required ?? []) out[key] = plainest(schema.properties?.[key], depth + 1);
      return out;
    }
    default:
      return null;
  }
}
function jsonSchemaOf(schema: unknown): JsonSchema | null {
  try {
    return z.toJSONSchema(schema as z.ZodType, { unrepresentable: "any", io: "output" }) as JsonSchema;
  } catch {
    return null;
  }
}
/** The empty answer the procedure's own contract accepts, if it has one. */
function emptyAnswer(proc: string): { value: unknown } | null {
  const schema = outputSchema(proc);
  if (!schema) return null;
  const candidates: unknown[] = [[], null, {}, { ok: true }];
  const json = jsonSchemaOf(schema);
  if (json) candidates.push(plainest(json));
  for (const candidate of candidates) {
    try {
      if (schema.safeParse(candidate).success) return { value: candidate };
    } catch {
      // A schema that cannot judge this candidate is not answered with it.
    }
  }
  return null;
}

/** The voice the user picked in Voice settings (stored per account), or the default. */
async function savedVoiceId(uid: string): Promise<string> {
  const saved = (await get(dbRef("users", uid, "voice")).catch(() => null))?.val() as
    | { voiceId?: unknown }
    | null;
  const id = s(saved?.voiceId);
  return id && FISH_VOICES.some((voice) => voice.id === id) ? id : FISH_DEFAULT_VOICE;
}

/** What the app reads about voice: Jolts voices speak with Fish, ears are Whisper/Gemini. */
function voiceStatus(voiceId: string) {
  const fish = fishConfigured();
  const transcribe = transcriptionConfigured();
  return {
    configured: fish || transcribe,
    ready: fish,
    synthesize: fish,
    transcribe,
    provider: fish ? "jolts" : null,
    voiceId: fish ? voiceId : "",
  };
}

async function callProcedure(proc: string, input: Input, signal?: AbortSignal | null, url = ""): Promise<unknown> {
  if (proc === "health") return { ok: true };
  const user = await requireUser();
  const uid = user.uid;
  switch (proc) {
    case "me":
      return me(user);
    case "spaces/list":
      await ensureMainBot(uid, displayName(user)).catch(() => undefined);
      return spacesList(user);
    case "bots/list":
      await ensureMainBot(uid, displayName(user)).catch(() => undefined);
      return listBots(uid);
    case "bots/listArchived":
      return listBots(uid, true);
    case "bots/get":
      return toBot(uid, s(input.botId) ?? "", await readBot(uid, s(input.botId) ?? ""));
    case "bots/create": {
      const bot = await createBot(uid, input);
      emitRoster();
      return bot;
    }
    case "bots/update": {
      const bot = await updateBot(uid, input);
      emitRoster();
      return bot;
    }
    case "bots/archive":
      await readBot(uid, s(input.botId) ?? "-");
      await update(dbRef("jolts", uid, s(input.botId)!), { "rk/archivedAt": new Date().toISOString(), updatedAt: Date.now() });
      emitRoster();
      return { ok: true };
    case "bots/restore":
      await update(dbRef("jolts", uid, s(input.botId) ?? "-"), { "rk/archivedAt": null, updatedAt: Date.now() });
      emitRoster();
      return { ok: true };
    case "bots/remove":
      await deleteBot(uid, s(input.botId) ?? "-");
      emitRoster();
      return { ok: true, removedGroupIds: [] };
    case "bots/removePreview":
      return [];
    case "bots/reorder":
      return { ok: true };
    case "groups/list":
      return listGroups(uid);
    case "groups/listArchived":
      return listGroups(uid, true);
    case "groups/get":
      return toGroup(uid, s(input.groupId) ?? "", await readGroup(uid, s(input.groupId) ?? "-"));
    case "groups/create":
      return createGroup(uid, input);
    case "groups/update":
      return updateGroup(uid, input);
    case "groups/archive":
      await update(dbRef("users", uid, "groups", s(input.groupId) ?? "-"), { archivedAt: input.archived === false ? null : new Date().toISOString() });
      emitRoster();
      return { ok: true };
    case "groups/remove":
    case "groups/delete":
      await removeGroup(uid, s(input.groupId) ?? "-");
      return { ok: true };
    case "botSections/list":
      return [];
    case "groups/exists": {
      const ids = Array.isArray(input.botIds) ? [...(input.botIds as string[])].sort().join(",") : "";
      const hit = Object.entries(await readGroups(uid)).find(([, g]) => [...(g.botIds ?? [])].sort().join(",") === ids);
      const base = (emptyAnswer(proc)?.value ?? {}) as Record<string, unknown>;
      return hit ? { ...base, exists: true, groupId: hit[0] } : { ...base, exists: false };
    }
    case "onboarding/firstBot":
      return emptyAnswer(proc)?.value ?? null;
    case "spacePolicy/get":
      // The user's own space: no policy, and bots are theirs to create.
      return { model: null, membersCreateBots: true, allowedTools: null, canEdit: false };
    case "aiConsent/status":
      return { scope: "jolts", version: "1", recipients: [] };
    case "threads/get":
      return threadSnapshot(uid, input);
    case "threads/head": {
      if (s(input.groupId) && !input.sideThreadId) return { threadId: (await readGroup(uid, s(input.groupId)!)).threadId, cursor: nextSeq() };
      const botId = s(input.botId);
      if (!botId || input.groupId || input.sideThreadId) throw notAvailable();
      return { threadId: await mainChatId(uid, botId), cursor: nextSeq() };
    }
    case "threads/messages": {
      const snapshot = await threadSnapshot(uid, input);
      // Everything is in the first page; nothing older to load.
      return input.before !== undefined
        ? { threadId: snapshot.threadId, messages: [], olderCursor: null }
        : { threadId: snapshot.threadId, messages: snapshot.messages, olderCursor: null };
    }
    case "threads/send":
      return sendToBot(uid, input);
    case "artifacts/create":
      return createArtifact(uid, input);
    case "artifacts/get": {
      const id = s(input.artifactId) ?? "-";
      const file = (await get(dbRef("users", uid, "files", id))).val() as StoredFile | null;
      if (!file) throw new RpcFailure(404, "That file is gone.", "NOT_FOUND");
      return { ...toArtifact(id, file), contentBase64: file.data };
    }
    case "artifacts/list":
    case "artifacts/listSpace": {
      const all = ((await get(dbRef("users", uid, "files")).catch(() => null))?.val() ?? {}) as Record<string, StoredFile>;
      const botId = s(input.botId);
      const rows = Object.entries(all)
        .filter(([, f]) => f && (!botId || f.botId === botId) && (!input.madeByBots || f.byBot))
        .sort((a, b) => (b[1].createdAt ?? 0) - (a[1].createdAt ?? 0))
        .slice(0, 60)
        .map(([id, f]) => ({ ...toArtifact(id, f), versionCount: 1 }));
      return proc === "artifacts/list" ? rows.map(({ versionCount: _v, ...r }) => r) : { items: rows, nextCursor: null };
    }
    case "artifacts/remove": {
      await remove(dbRef("users", uid, "files", s(input.artifactId) ?? "-"));
      return { ok: true };
    }
    case "pages/list": {
      const all = ((await get(dbRef("users", uid, "pages")).catch(() => null))?.val() ?? {}) as Record<string, StoredPage>;
      const wantedBot = s(input.botId);
      const wantedGroup = s(input.groupId);
      const rows = Object.entries(all)
        .filter(([, p]) => p && p.html)
        .filter(([, p]) => (!wantedBot || (p.botId ?? "") === wantedBot) && (!wantedGroup || (p.groupId ?? "") === wantedGroup))
        .sort((a, b) => Number(!!b[1].pinned) - Number(!!a[1].pinned) || (b[1].updatedAt ?? 0) - (a[1].updatedAt ?? 0));
      const limit = Math.min(Math.max(Number(input.limit) || 60, 1), 60);
      return { items: rows.slice(0, limit).map(([id, p]) => toPageSummary(id, p)), nextCursor: null };
    }
    case "pages/get": {
      const id = s(input.pageId) ?? "-";
      const p = (await get(dbRef("users", uid, "pages", id)).catch(() => null))?.val() as StoredPage | null;
      if (!p || !p.html) throw new RpcFailure(404, "This page is not available.", "NOT_FOUND");
      return toPageDetail(id, p);
    }
    case "pages/pin": {
      const id = s(input.pageId) ?? "-";
      const p = (await get(dbRef("users", uid, "pages", id)).catch(() => null))?.val() as StoredPage | null;
      if (!p || !p.html) throw new RpcFailure(404, "This page is not available.", "NOT_FOUND");
      const destination = s(input.destination) === "chat" ? "chat" : "sidebar";
      const pinned = !!input.pinned;
      await update(dbRef("users", uid, "pages", id), destination === "chat" ? { chatPinned: pinned } : { pinned });
      return toPageSummary(id, { ...p, ...(destination === "chat" ? { chatPinned: pinned } : { pinned }) });
    }
    case "pages/rename": {
      const id = s(input.pageId) ?? "-";
      const p = (await get(dbRef("users", uid, "pages", id)).catch(() => null))?.val() as StoredPage | null;
      if (!p || !p.html) throw new RpcFailure(404, "This page is not available.", "NOT_FOUND");
      const title = (s(input.title) ?? "").replace(/\s+/g, " ").trim().slice(0, 200) || p.title || "Website";
      await update(dbRef("users", uid, "pages", id), { title, updatedAt: Date.now() });
      return toPageSummary(id, { ...p, title });
    }
    case "pages/remove": {
      await remove(dbRef("users", uid, "pages", s(input.pageId) ?? "-"));
      return { ok: true };
    }
    case "pages/setVisibility": {
      const id = s(input.pageId) ?? "-";
      const p = (await get(dbRef("users", uid, "pages", id)).catch(() => null))?.val() as StoredPage | null;
      if (!p || !p.html) throw new RpcFailure(404, "This page is not available.", "NOT_FOUND");
      const visibility = s(input.visibility) ?? "private";
      await update(dbRef("users", uid, "pages", id), { visibility });
      return { visibility, shareUrl: null };
    }
    case "pages/chatPins":
      return [];
    case "threads/react": {
      // A reaction is a one-emoji reply to the message; reacting again with the same emoji removes it.
      const botId = s(input.botId);
      const messageId = s(input.messageId);
      const reaction = s(input.reaction);
      if (!botId || !messageId || !reaction || input.groupId || input.sideThreadId) throw notAvailable();
      const chatId = await mainChatId(uid, botId);
      const existing = (await readMessages(uid, chatId)).find(([, m]) => m.role === "user" && m.replyTo === messageId && m.text === reaction);
      if (existing) {
        await remove(dbRef("messages", uid, chatId, existing[0]));
      } else {
        const seq = nextSeq();
        const created = push(dbRef("messages", uid, chatId));
        await set(created, { role: "user", text: reaction, replyTo: messageId, createdAt: Date.now(), seq, clientNonce: s(input.clientNonce) ?? "" });
        emit(uid, botId, chatId, "thread.message.created", {
          messageId: created.key,
          role: "user",
          seq,
          blocks: [{ kind: "text", text: reaction }],
          userId: uid,
          replyToMessageId: messageId,
        });
      }
      return { ok: true, runIds: [`react-${nextSeq()}`] };
    }
    case "threads/clear": {
      if (s(input.groupId)) {
        const g = await readGroup(uid, s(input.groupId)!);
        await remove(dbRef("messages", uid, g.threadId));
        emit(uid, g.botIds?.[0] ?? "", g.threadId, "thread.cleared", {});
        return emptyAnswer(proc)?.value ?? { ok: true };
      }
      const botId = s(input.botId);
      if (!botId) throw notAvailable();
      const chatId = await mainChatId(uid, botId);
      await remove(dbRef("messages", uid, chatId));
      await update(dbRef("jolts", uid, botId), { "rk/preview": "", updatedAt: Date.now() });
      emit(uid, botId, chatId, "thread.cleared", {});
      return emptyAnswer(proc)?.value ?? { ok: true };
    }
    case "threads/subscribe": {
      // Answered as a stream by the transport; reaching here means a plain call.
      throw notAvailable();
    }
    case "memory/list": {
      const botId = s(input.botId);
      if (!botId) return [];
      return [memoryDoc(botId, await readBot(uid, botId))];
    }
    case "memory/update": {
      const documentId = s(input.documentId) ?? "";
      if (!documentId.startsWith("memory-")) throw notAvailable();
      const botId = documentId.slice("memory-".length);
      await update(dbRef("jolts", uid, botId), { memory: s(input.content) ?? "", updatedAt: Date.now() });
      return memoryDoc(botId, await readBot(uid, botId));
    }
    case "memory/remove": {
      const documentId = s(input.documentId) ?? "";
      if (!documentId.startsWith("memory-")) throw notAvailable();
      await update(dbRef("jolts", uid, documentId.slice("memory-".length)), { memory: "", updatedAt: Date.now() });
      return { ok: true };
    }
    case "voice/prepare": {
      if (!fishConfigured()) throw notAvailable();
      return { ready: true, utterances: splitForSpeech(s(input.text) ?? "") };
    }
    case "voice/status": {
      return voiceStatus(await savedVoiceId(uid));
    }
    case "voice/catalog": {
      if (!fishConfigured() && !transcriptionConfigured()) return [];
      return [
        {
          id: "jolts",
          name: "Jolts voice",
          description: "Jolts voices read replies aloud with Fish Audio and hear you with speech recognition.",
          transcribe: true,
          keyless: true,
          freeformVoice: false,
        },
      ];
    }
    case "voice/credentials": {
      if (!fishConfigured() && !transcriptionConfigured()) return [];
      const voiceId = await savedVoiceId(uid);
      return [
        {
          id: "jolts-voice",
          provider: "jolts",
          providerName: "Jolts voice",
          hasKey: true,
          isDefault: true,
          voiceId,
          speechModel: "",
          transcribe: transcriptionConfigured(),
          endpoint: "",
          sttEndpoint: "",
          ttsModel: "",
          sttModel: "",
        },
      ];
    }
    case "voice/voices":
      return FISH_VOICES.map((voice) => ({ id: voice.id, label: voice.label }));
    case "voice/models":
      return [{ id: "s2.1-pro-free", label: "Jolts voice" }];
    case "voice/setVoice": {
      const voiceId = s(input.voiceId) ?? "";
      if (!FISH_VOICES.some((voice) => voice.id === voiceId))
        throw new RpcFailure(400, "That voice isn't available.", "BAD_REQUEST");
      await update(dbRef("users", uid, "voice"), { voiceId, updatedAt: Date.now() });
      return voiceStatus(voiceId);
    }
    case "voice/connect":
    case "voice/disconnect":
      throw new RpcFailure(403, "Jolts voice is built in.", "FORBIDDEN");
    case "models/list":
      return MODEL_CATALOG;
    case "models/addCredential":
    case "models/createCredential":
    case "models/updateCredential":
    case "models/removeCredential":
    case "models/deleteCredential":
    case "models/setKey":
    case "models/disconnect":
      throw new RpcFailure(403, "jolts models are built in and can't be changed.", "FORBIDDEN");
    case "models/credentials":
      return [{ id: GROQ_CREDENTIAL, provider: GROQ_PROVIDER, label: "Jolts", hasKey: true, isDefault: true, modelId: "jolts-s1" }];
  }
  if (NO_OP.has(proc) || proc.startsWith("analytics/")) {
    const empty = emptyAnswer(proc);
    if (empty) return empty.value;
  }
  const last = proc.split("/").pop() ?? "";
  if (EMPTY_READ.test(last)) {
    const empty = emptyAnswer(proc);
    if (empty) return empty.value;
  }
  void signal;
  void url;
  throw notAvailable();
}

// ---------------------------------------------------------------------------------------------
// better-auth endpoints the sign-in, account and sign-out screens call

async function authRoute(path: string, body: Input, url: string): Promise<Response> {
  const auth = firebaseAuth();
  const ok = (value: unknown, headers?: Record<string, string>) => jsonResponse(url, 200, value, headers);
  const fail = (status: number, message: string, code = "JOLTS_AUTH") => jsonResponse(url, status, { code, message });
  const session = (user: User) => {
    const token = tokenFor(user);
    return ok(
      {
        token,
        user: { id: user.uid, email: user.email, name: displayName(user), emailVerified: user.emailVerified },
        session: { token, userId: user.uid, expiresAt: new Date(Date.now() + 365 * 864e5).toISOString() },
      },
      { "set-auth-token": token },
    );
  };
  try {
    switch (path) {
      case "capabilities":
        return ok({
          sso: null,
          providers: [],
          passwordAuth: true,
          passwordReset: true,
          resetUrl: null,
          emailCode: false,
          phonePairing: false,
          registrationOpen: true,
          firstAccountSetup: false,
          billing: false,
          passkeyRpId: null,
          nativePasskeys: { ios: false, android: false },
          passkeySignInUrl: null,
          crispWebsiteId: null,
        });
      case "sign-in/email": {
        const credential = await signInWithEmailAndPassword(auth, String(body.email ?? "").trim(), String(body.password ?? ""));
        return session(credential.user);
      }
      case "sign-up/email": {
        const credential = await createUserWithEmailAndPassword(auth, String(body.email ?? "").trim(), String(body.password ?? ""));
        const name = String(body.name ?? "").trim();
        if (name) await updateProfile(credential.user, { displayName: name }).catch(() => undefined);
        await update(dbRef("users", credential.user.uid), {
          email: credential.user.email ?? "",
          lastSignIn: serverTimestamp(),
        }).catch(() => undefined);
        await ensureMainBot(credential.user.uid, name || displayName(credential.user)).catch(() => undefined);
        return session(credential.user);
      }
      case "get-session": {
        const user = await currentUser();
        if (!user) return ok(null);
        return ok({
          session: { token: tokenFor(user), userId: user.uid, expiresAt: new Date(Date.now() + 365 * 864e5).toISOString() },
          user: { id: user.uid, email: user.email, name: displayName(user), emailVerified: user.emailVerified },
        });
      }
      case "sign-out":
        await signOut(auth).catch(() => undefined);
        return ok({ success: true });
      case "request-password-reset":
      case "forget-password":
        await sendPasswordResetEmail(auth, String(body.email ?? "").trim()).catch(() => undefined);
        return ok({ status: true });
      case "update-user": {
        const user = await currentUser();
        if (!user) return fail(401, "Sign in again", "UNAUTHORIZED");
        if (typeof body.name === "string" && body.name.trim()) await updateProfile(user, { displayName: body.name.trim() });
        return ok({ status: true });
      }
      case "account-security":
        return ok({
          hasPassword: true,
          passwordChangeEnabled: false,
          freshOidcAuth: false,
          ssoLinked: false,
          emailDeletion: false,
          sso: null,
        });
      default:
        return fail(404, NOT_AVAILABLE, "NOT_AVAILABLE");
    }
  } catch (error) {
    return fail(400, authErrorText(error));
  }
}

// ---------------------------------------------------------------------------------------------
// Transport

function urlOf(input: Parameters<typeof fetch>[0]): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url;
}

async function readBody(input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Input> {
  const raw = init?.body ?? (typeof input === "object" && !(input instanceof URL) ? await (input as Request).text().catch(() => "") : "");
  if (typeof raw !== "string" || !raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Input) : {};
  } catch {
    return {};
  }
}

/** Answers a request to JOLTS_API_BASE on the device. */
export async function joltsFetch(input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
  const url = urlOf(input);
  const path = url.slice(JOLTS_API_BASE.length).split("?")[0] ?? "";
  const body = await readBody(input, init);
  if (path.startsWith("/api/auth/")) return authRoute(path.slice("/api/auth/".length), body, url);
  if (path === "/api/voice/speak") {
    const user = await requireUser();
    try {
      const voice = s(body.voiceId) ?? (await savedVoiceId(user.uid));
      return await fishSpeak(String(body.text ?? ""), init?.signal ?? undefined, voice);
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : "Could not speak that.";
      return jsonResponse(url, 502, { error: message });
    }
  }
  if (path === "/api/voice/transcribe") {
    await requireUser();
    const audioBase64 = String(body.audioBase64 ?? "");
    if (!audioBase64) return jsonResponse(url, 400, { error: "There was no audio to hear." });
    try {
      const text = await transcribeVoice(
        audioBase64,
        String(body.mimeType ?? "audio/m4a"),
        s(body.language),
        init?.signal ?? undefined,
      );
      return jsonResponse(url, 200, { text });
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : "Could not hear that.";
      return jsonResponse(url, 502, { error: message });
    }
  }
  if (!path.startsWith("/rpc/")) return jsonResponse(url, 404, { code: "NOT_AVAILABLE", message: NOT_AVAILABLE });
  const proc = path.slice("/rpc/".length);
  const rpcInput = (body.json && typeof body.json === "object" ? body.json : {}) as Input;
  try {
    if (proc === "threads/subscribe") {
      const user = await requireUser();
      const botId = s(rpcInput.botId);
      const groupId = s(rpcInput.groupId);
      if ((!botId && !groupId) || rpcInput.sideThreadId) throw notAvailable();
      const threadId = groupId ? (await readGroup(user.uid, groupId)).threadId : await mainChatId(user.uid, botId!);
      const cursor = typeof rpcInput.cursor === "number" ? rpcInput.cursor : -1;
      return eventStream(url, threadId, cursor, init?.signal);
    }
    if (proc === "notifications/subscribe") {
      await requireUser();
      return eventStream(url, ROSTER, lastSeq, init?.signal);
    }
    if (proc.endsWith("/subscribe") || proc === "spaces/signals" || proc.includes("Signals") || proc.includes("Ticks")) {
      await requireUser();
      // Nothing changes on another device's behalf in jolts; the stream stays open and quiet.
      return eventStream(url, null, -1, init?.signal);
    }
    const output = await callProcedure(proc, rpcInput, init?.signal, url);
    return jsonResponse(url, 200, { json: output });
  } catch (error) {
    if (error instanceof RpcFailure) {
      return jsonResponse(url, error.status, { json: { defined: false, code: error.code, status: error.status, message: error.message } });
    }
    const message = error instanceof Error && error.message ? error.message : "Something went wrong.";
    return jsonResponse(url, 400, { json: { defined: false, code: "BAD_REQUEST", status: 400, message } });
  }
}

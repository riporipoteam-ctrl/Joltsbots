// Bots, chats, messages and bot memory, kept per user in the Realtime Database under `jolts/`.
import {
  type Unsubscribe,
  get,
  limitToLast,
  onValue,
  orderByChild,
  push,
  query,
  ref,
  remove,
  serverTimestamp,
  set,
  update,
} from "firebase/database";
import { JOLTS_ROOT, firebaseDb } from "./firebase";
import { type ChatTurn, DEFAULT_MODEL, type Source, groqReply } from "./groq";

export type Bot = {
  id: string;
  name: string;
  instructions: string;
  model: string;
  memory: string;
  createdAt: number;
  updatedAt: number;
};
export type Chat = { id: string; botId: string; title: string; createdAt: number; updatedAt: number };
export type Message = {
  id: string;
  role: "user" | "assistant" | "error";
  text: string;
  sources?: Source[];
  createdAt: number;
};

const path = (...parts: string[]) => [JOLTS_ROOT, ...parts].join("/");
const r = (...parts: string[]) => ref(firebaseDb(), path(...parts));

function list<T>(value: Record<string, Omit<T, "id">> | null): (T & { id: string })[] {
  return Object.entries(value ?? {}).map(([id, v]) => ({ ...(v as object), id }) as T & { id: string });
}

export async function saveProfile(uid: string, email: string | null): Promise<void> {
  await update(r("users", uid), { email: email ?? "", lastSignIn: serverTimestamp() });
}

export function watchBots(uid: string, onBots: (bots: Bot[]) => void, onError: (e: Error) => void): Unsubscribe {
  return onValue(
    r("jolts", uid),
    (snap) => onBots(list<Bot>(snap.val()).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))),
    onError,
  );
}

export async function getBot(uid: string, botId: string): Promise<Bot | null> {
  const snap = await get(r("jolts", uid, botId));
  return snap.exists() ? ({ ...snap.val(), id: botId } as Bot) : null;
}

export async function saveBot(
  uid: string,
  botId: string | undefined,
  fields: Pick<Bot, "name" | "instructions" | "model"> & { memory?: string },
): Promise<string> {
  const now = Date.now();
  if (botId) {
    await update(r("jolts", uid, botId), { ...fields, updatedAt: now });
    return botId;
  }
  const created = push(r("jolts", uid));
  await set(created, {
    name: fields.name,
    instructions: fields.instructions,
    model: fields.model || DEFAULT_MODEL,
    memory: fields.memory ?? "",
    createdAt: now,
    updatedAt: now,
  });
  return created.key as string;
}

/** Removes the bot with every chat and message it had. */
export async function deleteBot(uid: string, botId: string): Promise<void> {
  const chats = list<Chat>((await get(r("chats", uid))).val()).filter((c) => c.botId === botId);
  const updates: Record<string, null> = { [path("jolts", uid, botId)]: null };
  for (const c of chats) {
    updates[path("chats", uid, c.id)] = null;
    updates[path("messages", uid, c.id)] = null;
  }
  await update(ref(firebaseDb()), updates);
}

export async function appendMemory(uid: string, botId: string, note: string): Promise<void> {
  const bot = await getBot(uid, botId);
  if (!bot) return;
  const memory = [bot.memory?.trim(), `- ${note.trim()}`].filter(Boolean).join("\n").slice(-6000);
  await update(r("jolts", uid, botId), { memory, updatedAt: Date.now() });
}

export function watchChats(
  uid: string,
  botId: string,
  onChats: (chats: Chat[]) => void,
  onError: (e: Error) => void,
): Unsubscribe {
  return onValue(
    r("chats", uid),
    (snap) =>
      onChats(
        list<Chat>(snap.val())
          .filter((c) => c.botId === botId)
          .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)),
      ),
    onError,
  );
}

export async function createChat(uid: string, botId: string): Promise<string> {
  const now = Date.now();
  const created = push(r("chats", uid));
  await set(created, { botId, title: "New chat", createdAt: now, updatedAt: now });
  return created.key as string;
}

export async function deleteChat(uid: string, chatId: string): Promise<void> {
  await update(ref(firebaseDb()), { [path("chats", uid, chatId)]: null, [path("messages", uid, chatId)]: null });
}

export function watchMessages(
  uid: string,
  chatId: string,
  onMessages: (messages: Message[]) => void,
  onError: (e: Error) => void,
): Unsubscribe {
  return onValue(
    query(r("messages", uid, chatId), orderByChild("createdAt"), limitToLast(200)),
    (snap) => {
      const out: Message[] = [];
      snap.forEach((child) => {
        out.push({ ...child.val(), id: child.key as string });
      });
      onMessages(out);
    },
    onError,
  );
}

function systemPrompt(bot: Bot): string {
  const parts = [`You are ${bot.name || "a jolts bot"}, an AI teammate in the jolts app.`];
  if (bot.instructions?.trim()) parts.push(`Instructions:\n${bot.instructions.trim()}`);
  if (bot.memory?.trim()) parts.push(`What you remember about the user:\n${bot.memory.trim()}`);
  return parts.join("\n\n");
}

/** Saves the user's message, asks Groq for the bot's reply, and saves that (or the error). */
export async function sendMessage(
  uid: string,
  bot: Bot,
  chatId: string,
  text: string,
  history: Message[],
  onPartial: (text: string) => void = () => undefined,
) {
  const now = Date.now();
  await set(push(r("messages", uid, chatId)), { role: "user", text, createdAt: now });
  const chatUpdate: Record<string, unknown> = { updatedAt: now };
  if (!history.some((m) => m.role === "user")) chatUpdate.title = text.slice(0, 60);
  await update(r("chats", uid, chatId), chatUpdate);

  const turns: ChatTurn[] = [
    { role: "system", content: systemPrompt(bot) },
    ...history
      .filter((m) => m.role !== "error")
      .slice(-30)
      .map((m) => ({ role: m.role as "user" | "assistant", content: m.text })),
    { role: "user", content: text },
  ];
  try {
    const reply = await groqReply(bot.model || DEFAULT_MODEL, turns, onPartial);
    await set(push(r("messages", uid, chatId)), {
      role: "assistant",
      text: reply.text,
      model: reply.model,
      ...(reply.sources.length ? { sources: reply.sources } : {}),
      createdAt: Date.now(),
    });
  } catch (error) {
    await set(push(r("messages", uid, chatId)), {
      role: "error",
      text: error instanceof Error ? error.message : "The reply failed.",
      createdAt: Date.now(),
    });
  }
  await update(r("chats", uid, chatId), { updatedAt: Date.now() });
}

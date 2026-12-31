// Jolt coins, plans (Plus / Max) and the owner's admin tools.
// Everything lives in the Realtime Database under jolts/: users/<uid>/{plan,coins,coinDay,streak,banned,usage},
// announcements/<id>, so it works without a server like the rest of jolts.
import { get, push, ref, remove, update } from "firebase/database";
import { JOLTS_ROOT, firebaseAuth, firebaseDb } from "./firebase";

/** The only account that sees the Admin page. */
export const ADMIN_EMAIL = "ripoteam6000@gmail.com";

export type PlanId = "free" | "plus" | "max";

export type PlanLimits = { s2Monthly: number; voiceDaily: number; voiceWeekly: number };

export type PlanInfo = {
  id: Exclude<PlanId, "free">;
  name: string;
  cost: number;
  tagline: string;
  perks: string[];
};

/** What each plan costs in Jolt coins. */
export const PLANS: PlanInfo[] = [
  {
    id: "plus",
    name: "Plus",
    cost: 1000,
    tagline: "More of everything",
    perks: [
      "200 Jolts S2 messages a month (10× the free limit)",
      "200 voice messages a day · 600 a week",
      "Plus badge on your profile",
    ],
  },
  {
    id: "max",
    name: "Max",
    cost: 15000,
    tagline: "No limits",
    perks: [
      "Unlimited Jolts S2",
      "Unlimited voice messages",
      "Max badge on your profile",
      "Early access to new features",
    ],
  },
];

export const PLAN_LIMITS: Record<PlanId, PlanLimits> = {
  free: { s2Monthly: 20, voiceDaily: 50, voiceWeekly: 150 },
  plus: { s2Monthly: 200, voiceDaily: 200, voiceWeekly: 600 },
  max: { s2Monthly: 1_000_000, voiceDaily: 1_000_000, voiceWeekly: 1_000_000 },
};

export const PLAN_NAME: Record<PlanId, string> = { free: "Free", plus: "Plus", max: "Max" };

/** Jolt coins for coming back and chatting with a bot each day: 100 for day 1, +25 per streak day, capped. */
export const DAILY_COIN_BASE = 100;
export const DAILY_COIN_STEP = 25;
export const DAILY_COIN_CAP = 250;

export function normalizePlan(value: unknown): PlanId {
  return value === "plus" || value === "max" ? value : "free";
}

export function dailyReward(streak: number): number {
  const day = Math.max(1, streak);
  return Math.min(DAILY_COIN_CAP, DAILY_COIN_BASE + (day - 1) * DAILY_COIN_STEP);
}

const pad = (n: number) => String(n).padStart(2, "0");
export function todayKey(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
function yesterdayKey(now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  return todayKey(d);
}

const userRef = (uid: string, ...parts: string[]) =>
  ref(firebaseDb(), [JOLTS_ROOT, "users", uid, ...parts].join("/"));

async function numberAt(uid: string, ...parts: string[]): Promise<number> {
  const v = (await get(userRef(uid, ...parts)).catch(() => null))?.val();
  return typeof v === "number" ? v : 0;
}

async function stringAt(uid: string, ...parts: string[]): Promise<string> {
  const v = (await get(userRef(uid, ...parts)).catch(() => null))?.val();
  return typeof v === "string" ? v : "";
}

export type Economy = {
  plan: PlanId;
  coins: number;
  streak: number;
  lastClaimDay: string;
  /** Coins waiting for today's chat, or 0 when today's already claimed. */
  rewardToday: number;
};

export async function economy(uid: string): Promise<Economy> {
  const [planRaw, coins, streak, lastClaimDay] = await Promise.all([
    stringAt(uid, "plan"),
    numberAt(uid, "coins"),
    numberAt(uid, "streak"),
    stringAt(uid, "coinDay"),
  ]);
  const today = todayKey();
  const claimedToday = lastClaimDay === today;
  const nextStreak = lastClaimDay === yesterdayKey() ? Math.max(1, streak) + 1 : 1;
  return {
    plan: normalizePlan(planRaw),
    coins,
    streak,
    lastClaimDay,
    rewardToday: claimedToday ? 0 : dailyReward(nextStreak),
  };
}

export async function planOf(uid: string): Promise<PlanId> {
  return normalizePlan(await stringAt(uid, "plan"));
}

export async function limitsFor(uid: string): Promise<PlanLimits> {
  return PLAN_LIMITS[await planOf(uid)];
}

export type ClaimResult = { awarded: number; streak: number; coins: number };

/** First chat of the day pays Jolt coins; coming back consecutive days pays more. */
export async function claimDailyCoins(uid: string, now = new Date()): Promise<ClaimResult | null> {
  const today = todayKey(now);
  const [lastClaimDay, streakRaw, coinsRaw] = await Promise.all([
    stringAt(uid, "coinDay"),
    numberAt(uid, "streak"),
    numberAt(uid, "coins"),
  ]);
  if (lastClaimDay === today) return null;
  const streak = lastClaimDay === yesterdayKey(now) ? Math.max(1, streakRaw) + 1 : 1;
  const awarded = dailyReward(streak);
  const coins = coinsRaw + awarded;
  // Check again right before writing so two chats at once do not pay twice.
  const latest = await stringAt(uid, "coinDay");
  if (latest === today) return null;
  await update(userRef(uid), { coinDay: today, streak, coins }).catch(() => undefined);
  return { awarded, streak, coins };
}

export class CoinsError extends Error {}

/** Buys Plus or Max with Jolt coins. */
export async function buyPlan(uid: string, plan: PlanId): Promise<Economy> {
  const info = PLANS.find((p) => p.id === plan);
  if (!info) throw new CoinsError("That plan can't be bought.");
  const eco = await economy(uid);
  if (eco.plan === plan) throw new CoinsError(`You're already on ${info.name}.`);
  if (eco.coins < info.cost) {
    throw new CoinsError(`You need ${(info.cost - eco.coins).toLocaleString()} more Jolt coins for ${info.name}.`);
  }
  const next = eco.coins - info.cost;
  await update(userRef(uid), { plan, coins: next });
  return { ...eco, plan, coins: next };
}

// ---------------------------------------------------------------------------------------------
// Admin

export function isAdminEmail(email: string | null | undefined): boolean {
  return (email ?? "").trim().toLowerCase() === ADMIN_EMAIL;
}

export function currentIsAdmin(): boolean {
  return isAdminEmail(firebaseAuth().currentUser?.email);
}

export type AdminUser = {
  uid: string;
  email: string;
  name: string;
  plan: PlanId;
  coins: number;
  banned: boolean;
  s2Used: number;
  voiceDayUsed: number;
  voiceWeekUsed: number;
  msgWeekUsed: number;
};

/** Every account in the database, for the owner's Admin page. */
export async function listUsers(): Promise<AdminUser[]> {
  const authNow = firebaseAuth().currentUser;
  let all: Record<string, Record<string, unknown>> | null = null;
  try {
    all = (await get(ref(firebaseDb(), [JOLTS_ROOT, "users"].join("/")))).val() as
      | Record<string, Record<string, unknown>>
      | null;
  } catch {
    // The database rules let each account read only its own record, so the whole list is
    // refused. The Admin page still works for the signed-in account: read just that record.
    all = null;
  }
  if (!all && authNow) {
    const mine = (await get(userRef(authNow.uid)).catch(() => null))?.val() as Record<string, unknown> | null;
    if (mine) all = { [authNow.uid]: mine };
  }
  const users: AdminUser[] = [];
  for (const [uid, raw] of Object.entries(all ?? {})) {
    if (!raw || typeof raw !== "object") continue;
    const usage = (raw.usage ?? {}) as Record<string, unknown>;
    const latest = (obj: unknown): number => {
      if (!obj || typeof obj !== "object") return 0;
      const values = Object.values(obj as Record<string, unknown>).filter((v) => typeof v === "number");
      return values.length ? Math.max(...(values as number[])) : 0;
    };
    users.push({
      uid,
      email: typeof raw.email === "string" ? raw.email : "",
      name: typeof raw.name === "string" ? raw.name : "",
      plan: normalizePlan(raw.plan),
      coins: typeof raw.coins === "number" ? raw.coins : 0,
      banned: raw.banned === true,
      s2Used: latest(usage.s2),
      voiceDayUsed: latest(usage.voiceDay),
      voiceWeekUsed: latest(usage.voiceWeek),
      msgWeekUsed: latest(usage.msgWeek),
    });
  }
  // The signed-in owner is always listed, even before any other record was written.
  const auth = firebaseAuth().currentUser;
  if (auth && !users.some((u) => u.uid === auth.uid)) {
    const mine = (all?.[auth.uid] ?? {}) as Record<string, unknown>;
    users.push({
      uid: auth.uid,
      email: auth.email ?? "",
      name: auth.displayName ?? "",
      plan: normalizePlan(mine.plan),
      coins: typeof mine.coins === "number" ? (mine.coins as number) : 0,
      banned: mine.banned === true,
      s2Used: 0,
      voiceDayUsed: 0,
      voiceWeekUsed: 0,
      msgWeekUsed: 0,
    });
  }
  return users.sort((a, b) => (a.email || a.uid).localeCompare(b.email || b.uid));
}

export async function adminSetPlan(uid: string, plan: PlanId): Promise<void> {
  await update(userRef(uid), { plan });
}

export async function adminAddCoins(uid: string, amount: number): Promise<void> {
  const coins = Math.max(0, (await numberAt(uid, "coins")) + Math.round(amount));
  await update(userRef(uid), { coins });
}

export async function adminSetBanned(uid: string, banned: boolean): Promise<void> {
  await update(userRef(uid), { banned });
}

/** Clears usage counters for one account: restores S2 and voice allowances. */
export async function adminResetUsage(uid: string): Promise<void> {
  await remove(userRef(uid, "usage")).catch(() => undefined);
}

export async function adminResetAllUsage(): Promise<number> {
  const users = await listUsers();
  await Promise.all(users.map((u) => adminResetUsage(u.uid)));
  return users.length;
}

export async function isBanned(uid: string): Promise<boolean> {
  const v = (await get(userRef(uid, "banned")).catch(() => null))?.val();
  return v === true;
}

export type Announcement = { id: string; title: string; body: string; at: number };

/** Pushes an update notice to every user's Notifications page. */
export async function publishAnnouncement(title: string, body: string): Promise<void> {
  const t = title.trim();
  const b = body.trim();
  if (!t && !b) throw new CoinsError("Write a title or a message first.");
  await push(ref(firebaseDb(), [JOLTS_ROOT, "announcements"].join("/")), {
    title: t,
    body: b,
    at: Date.now(),
  });
}

export async function listAnnouncements(): Promise<Announcement[]> {
  const raw = (await get(ref(firebaseDb(), [JOLTS_ROOT, "announcements"].join("/"))).catch(() => null))?.val() as
    | Record<string, { title?: unknown; body?: unknown; at?: unknown }>
    | null;
  return Object.entries(raw ?? {})
    .map(([id, a]) => ({
      id,
      title: typeof a?.title === "string" ? a.title : "",
      body: typeof a?.body === "string" ? a.body : "",
      at: typeof a?.at === "number" ? a.at : 0,
    }))
    .sort((a, b) => b.at - a.at);
}

export async function deleteAnnouncement(id: string): Promise<void> {
  await remove(ref(firebaseDb(), [JOLTS_ROOT, "announcements", id].join("/")));
}

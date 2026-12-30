// Free-plan limits, counted per user in the Realtime Database under jolts/users/<uid>/usage.
// Jolts S2: 20 messages a month. Voice calls: 50 messages a day and 150 a week.
// Counting happens on the device, so it is a fair-use limit, not a hard server-side wall.
import { get, ref, runTransaction } from "firebase/database";
import { JOLTS_ROOT, firebaseAuth, firebaseDb } from "./firebase";
import { limitsFor, type PlanId, type PlanLimits, planOf } from "./plans";

export const LIMITS = { s2Monthly: 20, voiceDaily: 50, voiceWeekly: 150 } as const;

const pad = (n: number) => String(n).padStart(2, "0");
export function periodKeys(now = new Date()) {
  const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const month = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  // ISO week: Thursday of this week decides the year.
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const dow = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dow);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 864e5 + 1) / 7);
  return { day, month, week: `${d.getUTCFullYear()}-W${pad(week)}` };
}

export function nextReset(kind: "day" | "week" | "month", now = new Date()): Date {
  if (kind === "day") return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (kind === "month") return new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const dow = now.getDay() || 7;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + (8 - dow));
}

const usageRef = (uid: string, ...parts: string[]) => ref(firebaseDb(), [JOLTS_ROOT, "users", uid, "usage", ...parts].join("/"));

async function read(uid: string, ...parts: string[]): Promise<number> {
  const v = (await get(usageRef(uid, ...parts)).catch(() => null))?.val();
  return typeof v === "number" ? v : 0;
}

async function bump(uid: string, ...parts: string[]) {
  await runTransaction(usageRef(uid, ...parts), (v) => (typeof v === "number" ? v : 0) + 1).catch(() => undefined);
}

/** Every reply this week, for the weekly usage bar in Settings. */
export async function countWeeklyMessage(uid: string): Promise<void> {
  await bump(uid, "msgWeek", periodKeys().week);
}

export type UsageStatus = {
  msgWeekUsed: number;
  s2Used: number;
  voiceDayUsed: number;
  voiceWeekUsed: number;
  plan: PlanId;
  limits: PlanLimits;
};

export async function usageStatus(uid: string): Promise<UsageStatus> {
  const k = periodKeys();
  const [msgWeekUsed, s2Used, voiceDayUsed, voiceWeekUsed] = await Promise.all([
    read(uid, "msgWeek", k.week),
    read(uid, "s2", k.month),
    read(uid, "voiceDay", k.day),
    read(uid, "voiceWeek", k.week),
  ]);
  const [plan, limits] = await Promise.all([planOf(uid), limitsFor(uid)]);
  return { msgWeekUsed, s2Used, voiceDayUsed, voiceWeekUsed, plan, limits };
}

/** True and counted when an S2 message is still inside the month's free allowance. */
export async function countS2Message(uid: string): Promise<boolean> {
  const k = periodKeys();
  const limits = await limitsFor(uid);
  if ((await read(uid, "s2", k.month)) >= limits.s2Monthly) return false;
  await bump(uid, "s2", k.month);
  return true;
}

export class VoiceLimitError extends Error {}

/** Counts one voice-call message, or throws a friendly error once the day's or week's limit is reached. */
export async function countVoiceMessage(): Promise<void> {
  const uid = firebaseAuth().currentUser?.uid;
  if (!uid) return;
  const k = periodKeys();
  const limits = await limitsFor(uid);
  const [day, week] = await Promise.all([read(uid, "voiceDay", k.day), read(uid, "voiceWeek", k.week)]);
  if (week >= limits.voiceWeekly) {
    throw new VoiceLimitError(`You've used all ${limits.voiceWeekly === 1_000_000 ? "the" : limits.voiceWeekly} voice messages this week. They reset ${nextReset("week").toDateString()}.`);
  }
  if (day >= limits.voiceDaily) {
    throw new VoiceLimitError(`You've used all ${limits.voiceDaily === 1_000_000 ? "the" : limits.voiceDaily} voice messages today. They reset tomorrow.`);
  }
  await Promise.all([bump(uid, "voiceDay", k.day), bump(uid, "voiceWeek", k.week)]);
}

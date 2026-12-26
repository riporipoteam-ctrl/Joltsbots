import type { Effort } from "./catalog.ts";
import { TIERS } from "./catalog.ts";
import {
  addAudit,
  addNotification,
  economy,
  getEffectiveTier,
  joltById,
  newId,
  persist,
  state,
  tierLimits,
  userById,
  type Jolt,
  type Routine,
  type Task,
  type User,
} from "./db.ts";
import { HttpError, now } from "./util.ts";
import { createTask, scheduleTaskRun } from "./engine.ts";

/**
 * Routines: scheduled or event-triggered tasks, with honest limits.
 * - Triggers "new_email" / "new_pr" / "new_message" fire when the user taps a
 *   connector sync (event check) — no background scraping we cannot deliver.
 * - Cron schedules run on the server clock while the server is up; a missed
 *   window while the server is asleep runs at most once on next boot.
 */
const VALID_SCHEDULES = [
  "every_5m",
  "every_15m",
  "hourly",
  "every_3h",
  "every_6h",
  "every_12h",
  "daily_08:00",
  "daily_20:00",
  "weekly_mon_09:00",
] as const;

export function scheduleIntervalMs(schedule: string): number {
  switch (schedule) {
    case "every_5m":
      return 5 * 60_000;
    case "every_15m":
      return 15 * 60_000;
    case "hourly":
      return 3_600_000;
    case "every_3h":
      return 3 * 3_600_000;
    case "every_6h":
      return 6 * 3_600_000;
    case "every_12h":
      return 12 * 3_600_000;
    case "daily_08:00":
    case "daily_20:00":
      return 24 * 3_600_000;
    case "weekly_mon_09:00":
      return 7 * 24 * 3_600_000;
    default:
      return 0;
  }
}

export function validateSchedule(schedule: string): string {
  if (!(VALID_SCHEDULES as readonly string[]).includes(schedule)) {
    throw new HttpError(400, `Unsupported schedule "${schedule}". Choose one of: ${VALID_SCHEDULES.join(", ")}.`);
  }
  return schedule;
}

export function createRoutine(params: {
  user: User;
  jolt: Jolt;
  name: string;
  schedule: string;
  trigger: string;
  prompt: string;
}): Routine {
  const limits = tierLimits(getEffectiveTier(params.user));
  const count = state.routines.filter((r) => r.userId === params.user.id).length;
  if (count >= limits.routines) {
    throw new HttpError(403, `Your ${limits.label} plan allows ${limits.routines} routines. Unlock S2 with invites or credits for more.`, "ROUTINE_LIMIT");
  }
  validateSchedule(params.schedule);
  const validTriggers = ["manual", "new_email", "new_pr", "new_message", "daily_digest"];
  if (!validTriggers.includes(params.trigger)) throw new HttpError(400, `Unknown trigger "${params.trigger}".`);
  const routine: Routine = {
    id: newId("rtn"),
    userId: params.user.id,
    joltId: params.jolt.id,
    name: params.name.slice(0, 80),
    schedule: params.schedule,
    trigger: params.trigger,
    prompt: params.prompt.slice(0, 4000),
    enabled: true,
    createdAt: now(),
    nextRunAt: params.schedule !== "manual" ? now() + scheduleIntervalMs(params.schedule) : undefined,
    runs: [],
  };
  state.routines.push(routine);
  addAudit(params.user.id, "routine.created", `Created routine "${routine.name}"`, { routineId: routine.id });
  persist();
  return routine;
}

export function listRoutines(userId: string): Routine[] {
  return state.routines.filter((r) => r.userId === userId);
}

export function updateRoutine(userId: string, routineId: string, patch: Partial<Pick<Routine, "enabled" | "name" | "prompt" | "schedule" | "trigger">>): Routine {
  const routine = state.routines.find((r) => r.id === routineId && r.userId === userId);
  if (!routine) throw new HttpError(404, "Routine not found");
  if (patch.enabled != null) routine.enabled = Boolean(patch.enabled);
  if (patch.name) routine.name = patch.name.slice(0, 80);
  if (patch.prompt) routine.prompt = patch.prompt.slice(0, 4000);
  if (patch.schedule) {
    validateSchedule(patch.schedule);
    routine.schedule = patch.schedule;
  }
  if (patch.trigger) {
    if (!["manual", "new_email", "new_pr", "new_message", "daily_digest"].includes(patch.trigger)) {
      throw new HttpError(400, "Unknown trigger.");
    }
    routine.trigger = patch.trigger;
  }
  routine.nextRunAt = routine.schedule !== "manual" ? now() + scheduleIntervalMs(routine.schedule) : undefined;
  persist();
  return routine;
}

export function deleteRoutine(userId: string, routineId: string): void {
  const idx = state.routines.findIndex((r) => r.id === routineId && r.userId === userId);
  if (idx === -1) throw new HttpError(404, "Routine not found");
  const [removed] = state.routines.splice(idx, 1);
  addAudit(userId, "routine.deleted", `Deleted routine "${removed!.name}"`, { routineId });
  persist();
}

export function fireRoutine(
  userId: string,
  routineId: string,
  source: "schedule" | "event" | "manual",
  reason = "",
): Task | { error: string } {
  const routine = state.routines.find((r) => r.id === routineId && r.userId === userId);
  if (!routine) throw new HttpError(404, "Routine not found");
  if (!routine.enabled && source !== "manual") return { error: "Routine is paused." };
  const user = userById(userId);
  if (!user) return { error: "User missing." };
  const jolt = joltById(userId, routine.joltId);
  if (!jolt) return { error: "The routine's jolt was deleted. Reassign it." };
  const runId = newId("rrn");
  routine.runs.unshift({ id: runId, at: now(), status: "running" });
  if (routine.runs.length > 50) routine.runs.pop();
  routine.lastRunAt = now();
  routine.nextRunAt = routine.schedule !== "manual" ? now() + scheduleIntervalMs(routine.schedule) : undefined;
  persist();

  const { createTask: ct } = { createTask };
  try {
    const task = ct({
      user,
      jolt,
      title: `Routine: ${routine.name}`,
      prompt: `${routine.prompt}\n\n(This is routine "${routine.name}", triggered by ${source}${reason ? `: ${reason}` : ""}. Do the work and end with a clear summary.)`,
      chatId: null,
      effort: "low" as Effort,
      skipLimits: false,
    });
    task.routineId = routine.id;
    addAudit(userId, "routine.fired", `Routine "${routine.name}" started (task ${task.id})`, { routineId, source });
    scheduleTaskRun(task.id);
    // Watch the task and settle the run record.
    void watchRun(routine.id, task.id);
    return task;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const run = routine.runs.find((r) => r.id === runId);
    if (run) {
      run.status = "failed";
      run.error = message;
    }
    persist();
    return { error: message };
  }
}

async function watchRun(routineId: string, taskId: string): Promise<void> {
  const deadline = Date.now() + 10 * 60_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 4000));
    const routine = state.routines.find((r) => r.id === routineId);
    const task = state.tasks.find((t) => t.id === taskId);
    if (!routine || !task) return;
    const run = routine.runs.find((r) => r.id === routine.runs.find((x) => x.at <= task.createdAt)?.id);
    const rec = routine.runs.find((r) => r.status === "running");
    if (rec) {
      rec.status = task.status === "done" ? "success" : task.status === "failed" ? "failed" : "running";
      if (task.status === "done") rec.summary = task.result?.slice(0, 300);
      if (task.status === "failed") rec.error = task.error?.slice(0, 300);
      rec.model = task.modelUsed;
      rec.seconds = Math.round((Date.now() - task.createdAt) / 1000);
      persist();
      if (task.status === "done" || task.status === "failed" || task.status === "cancelled") return;
    }
    if (task.status !== "working" && task.status !== "queued") return;
  }
}

/** Cron tick: runs due routines. Called from the server loop. */
export function tickRoutines(): void {
  const t = now();
  for (const routine of state.routines) {
    if (!routine.enabled) continue;
    if (routine.schedule === "manual") continue;
    const next = routine.nextRunAt || 0;
    if (next > t) continue;
    const user = userById(routine.userId);
    if (!user || user.suspended) continue;
    const result = fireRoutine(routine.userId, routine.id, "schedule");
    if ("error" in result && result.error) {
      console.warn(`[routines] ${routine.name}: ${result.error}`);
    }
  }
}

/** Event triggers fire from a manual "sync now" so nothing is faked. */
export function fireTriggers(userId: string, trigger: string): { fired: string[]; skipped: string[] } {
  const fired: string[] = [];
  const skipped: string[] = [];
  for (const routine of state.routines.filter((r) => r.userId === userId && r.enabled && r.trigger === trigger)) {
    const result = fireRoutine(userId, routine.id, "event", trigger);
    if ("error" in result && result.error) skipped.push(`${routine.name}: ${result.error}`);
    else fired.push(routine.name);
  }
  return { fired, skipped };
}

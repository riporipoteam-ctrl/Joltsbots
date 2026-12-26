import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_SETTINGS,
  ECONOMY_DEFAULTS,
  EFFORT_INFO,
  TIERS,
  randomAvatar,
  type AvatarSpec,
  type Effort,
  type Tier,
} from "./catalog.ts";
import { DATA_DIR, HttpError, cleanPath, dayKey, makeInviteCode, mimeFor, now } from "./util.ts";
import { hashPassword, randomToken, sha256, verifyPassword } from "./crypto.ts";

export interface User {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  isAdmin: boolean;
  suspended: boolean;
  createdAt: number;
  s2Until: number;
  credits: number;
  inviteCode: string;
  invitedBy: string | null;
  invitedByCode: string | null;
  inviteEligibleAt: number;
  mainJoltId: string | null;
  settings: {
    onboarded: boolean;
    theme: "dark" | "light";
    motion: "system" | "reduce";
    transparency: "system" | "reduce";
    notifications: boolean;
    publicProfile: boolean;
    defaultEffort: Effort;
    dailyRewardClaimed: string;
    autoApprove: { send: boolean; publish: boolean; delete: boolean; signIn: boolean; purchase: boolean; install: boolean };
  };
  onboarding: Record<string, boolean>;
  lastIpHash: string;
  lastActiveAt: number;
  lastSeenJolts?: Record<string, number>;
}

export interface Jolt {
  id: string;
  userId: string;
  name: string;
  role: string;
  instructions: string;
  personality: string;
  tier: Tier;
  effortDefault: Effort;
  avatar: AvatarSpec;
  isMain: boolean;
  pinned: boolean;
  color: string;
  status: "idle" | "working" | "waiting" | "done" | "blocked" | "paused";
  statusNote: string;
  createdAt: number;
  updatedAt: number;
  skills: string[];
  connectors: string[];
  approvalRules: { send: boolean; publish: boolean; delete: boolean; signIn: boolean; purchase: boolean; install: boolean };
  computer: {
    state: "sleeping" | "booting" | "awake";
    currentUrl: string;
    tabs: { id: string; url: string; title: string }[];
    lastActiveAt: number;
    sessionCount: number;
  };
  templateSlug?: string;
  templateShared?: boolean;
  memoryCount?: number;
}

export interface Chat {
  id: string;
  userId: string;
  kind: "dm" | "group";
  title: string;
  joltIds: string[];
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  lastReadAt?: number;
  preview?: string;
}

export interface Message {
  id: string;
  chatId: string;
  userId: string;
  fromType: "user" | "jolt" | "system";
  fromJoltId?: string;
  toJoltId?: string;
  content: string;
  kind: "text" | "handoff" | "activity" | "artifact" | "approval" | "diff" | "system";
  meta?: Record<string, unknown>;
  createdAt: number;
}

export interface Task {
  id: string;
  userId: string;
  joltId: string;
  chatId: string | null;
  title: string;
  prompt: string;
  status: "queued" | "working" | "needs_approval" | "blocked" | "done" | "failed" | "cancelled";
  effort: Effort;
  tier: Tier;
  createdAt: number;
  startedAt?: number;
  endedAt?: number;
  progress: { step: number; total: number; label: string };
  activity: { at: number; text: string; kind?: string }[];
  result?: string;
  error?: string;
  modelUsed?: string;
  fallbacks?: string[];
  parentTaskId?: string | null;
  depth: number;
  budgetUsed: number;
  maxCreditsCharged?: number;
  approvalId?: string | null;
  routineId?: string | null;
  toolCalls: { name: string; args: Record<string, unknown>; result?: string; at: number }[];
  conversation?: { role: "user" | "assistant"; content: string }[];
  pendingApproval?: { tool: string; args: Record<string, unknown>; kind: string } | null;
}

export interface Approval {
  id: string;
  userId: string;
  joltId: string;
  taskId?: string | null;
  chatId?: string | null;
  kind: "send" | "publish" | "delete" | "signIn" | "purchase" | "install" | "create" | "generic";
  title: string;
  detail: string;
  payload: Record<string, unknown>;
  scopeNote?: string;
  status: "pending" | "allowed_once" | "always_allowed" | "denied" | "expired" | "failed";
  createdAt: number;
  expiresAt: number;
  decidedAt?: number;
  result?: string;
}

export interface Routine {
  id: string;
  userId: string;
  joltId: string;
  name: string;
  schedule: string;
  trigger: string;
  prompt: string;
  enabled: boolean;
  createdAt: number;
  lastRunAt?: number;
  nextRunAt?: number;
  runs: {
    id: string;
    at: number;
    status: "success" | "failed" | "running";
    model?: string;
    seconds?: number;
    summary?: string;
    error?: string;
  }[];
}

export interface Memory {
  id: string;
  userId: string;
  joltId: string | null;
  content: string;
  kind: "fact" | "preference" | "learned";
  createdAt: number;
}

export interface FileRec {
  id: string;
  userId: string;
  joltId: string;
  projectId: string | null;
  name: string;
  mime: string;
  size: number;
  kind: "artifact" | "page" | "upload" | "media";
  createdAt: number;
  updatedAt: number;
  versions: { at: number; size: number; note: string }[];
  published: boolean;
  sharedSlug?: string;
}

export interface Project {
  id: string;
  userId: string;
  joltId: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  published: boolean;
  publishSlug?: string;
  entry: string;
  version: number;
  versions: { version: number; at: number; note: string }[];
  shareSlug?: string;
}

export interface ConnectorInstall {
  id: string;
  userId: string;
  joltId: string;
  connectorId: string;
  accountLabel: string;
  status: "connected" | "needs_auth" | "revoked";
  scopes: string[];
  credentialEnc?: string | null;
  createdAt: number;
  lastUsedAt?: number;
}

export interface SkillRec {
  id: string;
  userId: string | null;
  name: string;
  category: string;
  summary: string;
  instructions: string;
  permissions: string[];
  safety: string;
  builtin: boolean;
  authorName?: string;
  installs: number;
  createdAt: number;
}

export interface JoltSkill {
  joltId: string;
  userId: string;
  skillId: string;
  enabled: boolean;
  installedAt: number;
}

export interface CreditEntry {
  id: string;
  userId: string;
  delta: number;
  reason: string;
  balance: number;
  at: number;
  kind: "earn" | "spend" | "grant" | "adjust";
}

export interface InviteRec {
  id: string;
  code: string;
  inviterId: string;
  inviteeId: string | null;
  inviteeEmailHash?: string;
  inviteeIpHash?: string;
  status: "pending" | "signup" | "rewarded" | "rejected";
  reason?: string;
  rewardDays?: number;
  rewardCredits?: number;
  createdAt: number;
  settledAt?: number;
}

export interface AuditEntry {
  id: string;
  userId: string;
  actorType: "user" | "jolt" | "system" | "admin";
  actorId?: string;
  action: string;
  summary: string;
  meta?: Record<string, unknown>;
  at: number;
}

export interface UsageRec {
  id: string;
  userId: string;
  joltId: string | null;
  taskId?: string | null;
  provider: string;
  model: string;
  tier: Tier;
  effort: Effort;
  tokensIn: number;
  tokensOut: number;
  credits: number;
  at: number;
  ok: boolean;
  error?: string;
}

export interface NotificationRec {
  id: string;
  userId: string;
  title: string;
  body: string;
  kind: "approval" | "done" | "blocked" | "info";
  joltId?: string;
  read: boolean;
  at: number;
}

export interface Suggestion {
  id: string;
  userId: string;
  title: string;
  body: string;
  actionType: "routine" | "skill" | "connector" | "none";
  dismissedAt?: number | null;
  createdAt: number;
}

export interface MCPRec {
  id: string;
  userId: string;
  name: string;
  url: string;
  connectorId: string;
  enabled: boolean;
  tools: { name: string; description: string }[];
  createdAt: number;
  lastError?: string | null;
}

export interface DbState {
  users: User[];
  sessions: { tokenHash: string; userId: string; createdAt: number; expiresAt: number; ua?: string; lastIpHash?: string }[];
  jolts: Jolt[];
  chats: Chat[];
  messages: Message[];
  tasks: Task[];
  approvals: Approval[];
  routines: Routine[];
  memories: Memory[];
  files: Record<string, { rec: FileRec }>;
  fileBlobs: Record<string, string>; // fileId -> base64 (or UTF-8 text for pages/small files)
  projects: Project[];
  projectFiles: Record<string, string>; // `${projectId}:${path}` -> content (utf8 text or base64 marker)
  versions: Record<string, { version: number; path: string; content: string; at: number; note: string }[]>; // projectId -> snapshots
  connectors: ConnectorInstall[];
  skills: SkillRec[];
  joltSkills: JoltSkill[];
  credits: CreditEntry[];
  invites: InviteRec[];
  audit: AuditEntry[];
  usage: UsageRec[];
  notifications: NotificationRec[];
  suggestions: Suggestion[];
  mcp: MCPRec[];
  settings: Record<string, unknown>;
  templates: { slug: string; userId: string; sourceJoltId: string; name: string; payload: Record<string, unknown>; createdAt: number; imports: number }[];
  reports: { id: string; userId: string; category: string; detail: string; status: "open" | "resolved"; at: number }[];
  featureFlags: Record<string, boolean>;
  announcements: { id: string; text: string; at: number; author: string }[];
  daily: Record<string, Record<string, number>>; // userId -> dayKey -> request count
  served: Record<string, { contentType: string; length: number; generatedAt: number; preview?: string }>;
  passwordResets: { tokenHash: string; userId: string; expiresAt: number }[];
  published: Record<string, { projectId: string; userId: string; name: string; files: { path: string; content: string }[]; at: number }>;
  oauthStates: Record<string, { userId: string; joltId: string; connectorId: string; provider: string; at: number }>;
  providerKeys: Record<string, { gemini?: string; groq?: string; openrouter?: string }>;
  invitesSettled?: boolean;
}

function emptyState(): DbState {
  return {
    users: [],
    sessions: [],
    jolts: [],
    chats: [],
    messages: [],
    tasks: [],
    approvals: [],
    routines: [],
    memories: [],
    files: {},
    fileBlobs: {},
    projects: [],
    projectFiles: {},
    versions: {},
    connectors: [],
    skills: [],
    joltSkills: [],
    credits: [],
    invites: [],
    audit: [],
    usage: [],
    notifications: [],
    suggestions: [],
    mcp: [],
    settings: { ...DEFAULT_SETTINGS },
    templates: [],
    reports: [],
    featureFlags: {},
    announcements: [],
    daily: {},
    served: {},
    passwordResets: [],
    published: {},
    oauthStates: {},
    providerKeys: {},
    invitesSettled: true,
  };
}

const STATE_PATH = path.join(DATA_DIR, "state.json");

function loadState(): DbState {
  try {
    if (fs.existsSync(STATE_PATH)) {
      const raw = fs.readFileSync(STATE_PATH, "utf8");
      const parsed = JSON.parse(raw) as Partial<DbState>;
      const base = emptyState();
      return { ...base, ...parsed, settings: { ...base.settings, ...(parsed.settings || {}) } };
    }
  } catch (err) {
    console.error("[db] failed to load state, starting fresh:", err);
  }
  return emptyState();
}

export const state: DbState = loadState();

let saveTimer: NodeJS.Timeout | null = null;

export function persist(immediate = false): void {
  if (immediate) {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = `${STATE_PATH}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify(state));
      fs.renameSync(tmp, STATE_PATH);
    } catch (err) {
      console.error("[db] persist failed:", err);
    }
    return;
  }
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    persist(true);
  }, 400);
}

export function resetStateForTests(): void {
  Object.assign(state, emptyState());
}

export function settings(): DbState["settings"] {
  return state.settings;
}

export function economy(): typeof ECONOMY_DEFAULTS & Record<string, number> {
  const custom = (state.settings.economy || {}) as Partial<typeof ECONOMY_DEFAULTS>;
  return { ...ECONOMY_DEFAULTS, ...custom };
}

export function featureFlag(name: string): boolean {
  const flags = (state.settings.flags || {}) as Record<string, boolean>;
  if (Object.prototype.hasOwnProperty.call(state.featureFlags, name)) return Boolean(state.featureFlags[name]);
  return flags[name] !== false;
}

let idCounter = 0;
export function newId(prefix: string): string {
  idCounter = (idCounter + 1) % 1296;
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36).padStart(2, "0")}${randomToken(6)}`;
}

export function getEffectiveTier(user: User): Tier {
  if (user.s2Until > now()) return "s2";
  return "s1";
}

export function tierLimits(tier: Tier) {
  return TIERS[tier];
}

export function userById(id: string): User | undefined {
  return state.users.find((u) => u.id === id);
}

export function userByEmail(email: string): User | undefined {
  const lower = email.trim().toLowerCase();
  return state.users.find((u) => u.email.toLowerCase() === lower);
}

export function joltsOf(userId: string): Jolt[] {
  return state.jolts.filter((j) => j.userId === userId);
}

export function joltById(userId: string, id: string): Jolt | undefined {
  return state.jolts.find((j) => j.id === id && j.userId === userId);
}

export function addAudit(userId: string, action: string, summary: string, meta?: Record<string, unknown>, actorType: AuditEntry["actorType"] = "user", actorId?: string): void {
  state.audit.unshift({ id: newId("aud"), userId, actorType, actorId, action, summary, meta, at: now() });
  if (state.audit.length > 5000) state.audit.length = 5000;
  persist();
}

export function addNotification(userId: string, kind: NotificationRec["kind"], title: string, body: string, joltId?: string): void {
  state.notifications.unshift({ id: newId("ntf"), userId, kind, title, body, joltId, read: false, at: now() });
  if (state.notifications.length > 500) state.notifications.length = 500;
  persist();
}

export function addCredits(userId: string, delta: number, reason: string, kind: CreditEntry["kind"] = delta >= 0 ? "earn" : "spend"): CreditEntry {
  const user = userById(userId);
  if (!user) throw new HttpError(404, "User not found");
  const before = user.credits;
  user.credits = Math.max(0, before + delta);
  const applied = user.credits - before;
  const entry: CreditEntry = {
    id: newId("crd"),
    userId,
    delta: applied,
    reason,
    balance: user.credits,
    at: now(),
    kind,
  };
  state.credits.unshift(entry);
  if (state.credits.length > 20000) state.credits.length = 20000;
  persist();
  return entry;
}

export function grantS2(userId: string, days: number, reason: string): void {
  const user = userById(userId);
  if (!user) return;
  const base = Math.max(user.s2Until, now());
  user.s2Until = base + days * 86400000;
  addAudit(userId, "s2.granted", `S2 granted for ${days} day(s): ${reason}`, { days });
  persist();
}

export function todayUsageCount(userId: string): number {
  return state.daily[userId]?.[dayKey()] || 0;
}

export function registerDailyUsage(userId: string): void {
  const key = dayKey();
  state.daily[userId] = state.daily[userId] || {};
  state.daily[userId]![key] = (state.daily[userId]![key] || 0) + 1;
}

export function createUser(params: {
  email: string;
  name: string;
  password: string;
  invitedBy?: string | null;
  invitedByCode?: string | null;
  ipHash?: string;
  isAdmin?: boolean;
  skipPassword?: boolean;
}): User {
  const email = params.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "Enter a valid email address.");
  if (!params.skipPassword && params.password.length < 8) throw new HttpError(400, "Password must be at least 8 characters.");
  if (userByEmail(email)) throw new HttpError(409, "An account with this email already exists.");
  let inviteCode = makeInviteCode();
  while (state.users.some((u) => u.inviteCode === inviteCode)) inviteCode = makeInviteCode();
  const user: User = {
    id: newId("usr"),
    email,
    name: params.name.trim().slice(0, 80) || email.split("@")[0]!,
    passwordHash: params.skipPassword ? "!external" : hashPassword(params.password),
    isAdmin: Boolean(params.isAdmin),
    suspended: false,
    createdAt: now(),
    s2Until: 0,
    credits: economy().signupCredits,
    inviteCode,
    invitedBy: params.invitedBy || null,
    invitedByCode: params.invitedByCode || null,
    inviteEligibleAt: now() + 24 * 3600 * 1000,
    mainJoltId: null,
    settings: {
      onboarded: false,
      theme: "dark",
      motion: "system",
      transparency: "system",
      notifications: true,
      publicProfile: false,
      defaultEffort: "medium",
      dailyRewardClaimed: "",
      autoApprove: { send: false, publish: false, delete: false, signIn: false, purchase: false, install: false },
    },
    onboarding: { profile: false, mainJolt: false, firstChat: false, firstTask: false },
    lastIpHash: params.ipHash || "",
    lastActiveAt: now(),
  };
  state.users.push(user);
  state.credits.unshift({
    id: newId("crd"),
    userId: user.id,
    delta: economy().signupCredits,
    reason: "Welcome credits",
    balance: user.credits,
    at: now(),
    kind: "earn",
  });
  if (params.invitedBy) {
    const rec: InviteRec = {
      id: newId("inv"),
      code: params.invitedByCode || "",
      inviterId: params.invitedBy,
      inviteeId: user.id,
      inviteeEmailHash: sha256(email),
      inviteeIpHash: params.ipHash || "",
      status: "pending",
      createdAt: now(),
    };
    state.invites.push(rec);
  }
  addAudit(user.id, "account.created", "Account created");
  persist();
  return user;
}

export function createSession(userId: string, ua?: string, ipHash?: string): string {
  const token = randomToken(32);
  state.sessions.push({
    tokenHash: sha256(token),
    userId,
    createdAt: now(),
    expiresAt: now() + 30 * 86400000,
    ua: ua?.slice(0, 160),
    lastIpHash: ipHash,
  });
  if (state.sessions.length > 5000) state.sessions = state.sessions.slice(-4000);
  persist();
  return token;
}

export function userBySessionToken(token: string | null | undefined): User | undefined {
  if (!token) return undefined;
  const hash = sha256(token);
  const s = state.sessions.find((x) => x.tokenHash === hash && x.expiresAt > now());
  if (!s) return undefined;
  return userById(s.userId);
}

export function revokeSession(token: string): void {
  const hash = sha256(token);
  state.sessions = state.sessions.filter((s) => s.tokenHash !== hash);
  persist();
}

export function publicUser(user: User) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    isAdmin: user.isAdmin,
    createdAt: user.createdAt,
    s2Until: user.s2Until,
    s2Active: user.s2Until > now(),
    tier: getEffectiveTier(user),
    credits: user.credits,
    inviteCode: user.inviteCode,
    invitedBy: user.invitedBy,
    mainJoltId: user.mainJoltId,
    settings: user.settings,
    onboarding: user.onboarding,
    suspended: user.suspended,
  };
}

export function publicJolt(j: Jolt) {
  const limits = tierLimits(getEffectiveTier(userById(j.userId)!));
  return {
    ...j,
    tierAllowed: j.tier === "s2" ? limits.allowMaxEffort || false : true,
    limits: { effortMax: limits.allowMaxEffort },
  };
}

export function createJolt(params: {
  userId: string;
  name: string;
  role?: string;
  instructions?: string;
  personality?: string;
  tier?: Tier;
  effortDefault?: Effort;
  avatar?: AvatarSpec;
  isMain?: boolean;
  templateSlug?: string;
  skills?: string[];
}): Jolt {
  const user = userById(params.userId);
  if (!user) throw new HttpError(404, "User not found");
  const tier = getEffectiveTier(user);
  const limits = tierLimits(tier);
  const current = joltsOf(user.id);
  if (current.length >= limits.jolts) {
    throw new HttpError(
      403,
      `Your ${limits.label} plan includes ${limits.jolts} jolts. Earn S2 with invites or credits to add more.`,
      "JOLT_LIMIT",
    );
  }
  const requestedTier = params.tier || "s1";
  const j: Jolt = {
    id: newId("jlt"),
    userId: user.id,
    name: (params.name || "New jolt").trim().slice(0, 40),
    role: (params.role || "Specialist").slice(0, 60),
    instructions: (params.instructions || "").slice(0, 8000),
    personality: (params.personality || "Helpful, concise, proactive.").slice(0, 500),
    tier: requestedTier === "s2" && tier === "s2" ? "s2" : "s1",
    effortDefault: params.effortDefault || "medium",
    avatar: params.avatar || randomAvatar(),
    isMain: Boolean(params.isMain) || current.length === 0,
    pinned: current.length === 0,
    color: "#" + (params.avatar?.color || "#7C5CFF").replace("#", ""),
    status: "idle",
    statusNote: "Ready",
    createdAt: now(),
    updatedAt: now(),
    skills: params.skills ? [...params.skills] : [],
    connectors: [],
    approvalRules: { ...user.settings.autoApprove },
    computer: { state: "sleeping", currentUrl: "about:blank", tabs: [], lastActiveAt: 0, sessionCount: 0 },
    templateSlug: params.templateSlug,
  };
  if (j.isMain || !user.mainJoltId) {
    if (user.mainJoltId) {
      const prev = joltById(user.id, user.mainJoltId);
      if (prev) prev.isMain = false;
    }
    j.isMain = true;
    user.mainJoltId = j.id;
  }
  state.jolts.push(j);
  // Install default skills for this jolt
  for (const skillId of j.skills) {
    if (!state.joltSkills.some((js) => js.joltId === j.id && js.skillId === skillId)) {
      state.joltSkills.push({ joltId: j.id, userId: user.id, skillId, enabled: true, installedAt: now() });
    }
  }
  // Create or ensure the main team room? No: chats are explicit. Create a DM for this jolt.
  const chat: Chat = {
    id: newId("cht"),
    userId: user.id,
    kind: "dm",
    title: j.name,
    joltIds: [j.id],
    pinned: j.pinned,
    createdAt: now(),
    updatedAt: now(),
  };
  state.chats.push(chat);
  addAudit(user.id, "jolt.created", `Created jolt "${j.name}"`, { joltId: j.id });
  persist();
  return j;
}

export function ensureMainJolt(user: User): Jolt {
  if (user.mainJoltId) {
    const found = joltById(user.id, user.mainJoltId);
    if (found) return found;
  }
  const existing = joltsOf(user.id);
  if (existing.length) {
    const main = existing.find((j) => j.isMain) || existing[0]!;
    main.isMain = true;
    user.mainJoltId = main.id;
    persist();
    return main;
  }
  return createJolt({
    userId: user.id,
    name: "Chief of Staff",
    role: "Chief of Staff",
    instructions:
      "You are the user's main jolt (Chief of Staff). Break large tasks into clear assignments for the right specialist jolts, command them, collect results, and report back with one concise summary. Installing connectors or skills always needs approval.",
    personality: "Calm, organized, decisive.",
    isMain: true,
    avatar: {
      type: "character",
      character: 0,
      color: "#7C5CFF",
      accent: "#38BDF8",
      accessory: "crown",
      seed: 11,
    },
  });
}

export function promptCost(effort: Effort) {
  return { credits: EFFORT_INFO[effort].credits, requests: 1, steps: EFFORT_INFO[effort].steps, budget: EFFORT_INFO[effort].budget };
}

export function writeFileBlob(userId: string, joltId: string, name: string, contentBase64: string, kind: FileRec["kind"], projectId: string | null = null, mime?: string): FileRec {
  const id = newId("fil");
  const cleanName = cleanPath(name).split("/").pop() || "file";
  const rec: FileRec = {
    id,
    userId,
    joltId,
    projectId,
    name: cleanName,
    mime: mime || mimeFor(cleanName),
    size: Math.floor((contentBase64.length * 3) / 4),
    kind,
    createdAt: now(),
    updatedAt: now(),
    versions: [{ at: now(), size: Math.floor((contentBase64.length * 3) / 4), note: "v1" }],
    published: false,
  };
  state.files[id] = { rec };
  state.fileBlobs[id] = contentBase64;
  return rec;
}

export function updateFileContent(fileId: string, contentBase64: string, note = "edited"): FileRec {
  const f = state.files[fileId];
  if (!f) throw new HttpError(404, "File not found");
  f.rec.updatedAt = now();
  f.rec.size = Math.floor((contentBase64.length * 3) / 4);
  f.rec.versions.push({ at: now(), size: f.rec.size, note });
  if (f.rec.versions.length > 25) f.rec.versions.shift();
  state.fileBlobs[fileId] = contentBase64;
  delete state.served[`/f/${fileId}`];
  persist();
  return f.rec;
}

export function readFileText(fileId: string): string {
  const b = state.fileBlobs[fileId];
  if (b == null) return "";
  return Buffer.from(b, "base64").toString("utf8");
}

export function writeProjectFile(projectId: string, filePath: string, content: string, note = "edit"): void {
  const project = state.projects.find((p) => p.id === projectId);
  if (!project) throw new HttpError(404, "Project not found");
  const p = cleanPath(filePath);
  if (!p) throw new HttpError(400, "Invalid path");
  const key = `${projectId}:${p}`;
  state.projectFiles[key] = content;
  project.updatedAt = now();
  project.version++;
  project.versions.push({ version: project.version, at: now(), note: `${note}: ${p}` });
  if (project.versions.length > 40) project.versions.shift();
  const vlist = state.versions[projectId] || [];
  vlist.push({ version: project.version, path: p, content, at: now(), note });
  if (vlist.length > 120) vlist.shift();
  state.versions[projectId] = vlist;
  persist();
}

export function listProjectFiles(projectId: string): { path: string; content: string }[] {
  const prefix = `${projectId}:`;
  return Object.entries(state.projectFiles)
    .filter(([k]) => k.startsWith(prefix))
    .map(([k, content]) => ({ path: k.slice(prefix.length), content }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

export function verifyUserPassword(user: User, password: string): boolean {
  return verifyPassword(password, user.passwordHash);
}

export type Effort = "low" | "medium" | "high" | "max";
export type Tier = "s1" | "s2";

export interface AvatarSpec {
  type?: "character" | "photo";
  character?: number;
  color?: string;
  accent?: string;
  accessory?: string;
  seed?: number;
  fileId?: string;
}

export interface UserSettings {
  onboarded: boolean;
  theme: "dark" | "light";
  motion: "system" | "reduce";
  transparency: "system" | "reduce";
  notifications: boolean;
  publicProfile: boolean;
  defaultEffort: Effort;
  dailyRewardClaimed: string;
  autoApprove: Record<string, boolean>;
}

export interface Me {
  id: string;
  email: string;
  name: string;
  isAdmin: boolean;
  createdAt: number;
  s2Until: number;
  s2Active: boolean;
  tier: Tier;
  credits: number;
  inviteCode: string;
  invitedBy: string | null;
  mainJoltId: string | null;
  settings: UserSettings;
  onboarding: Record<string, boolean>;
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
  approvalRules: Record<string, boolean>;
  computer: {
    state: "sleeping" | "booting" | "awake";
    currentUrl: string;
    tabs: { id: string; url: string; title: string }[];
    lastActiveAt: number;
    sessionCount: number;
  };
  templateSlug?: string;
}

export interface ChatSummary {
  id: string;
  kind: "dm" | "group";
  title: string;
  pinned: boolean;
  joltIds: string[];
  jolts: { id: string; name: string; avatar: AvatarSpec; status: string; isMain: boolean; role: string; tier: Tier }[];
  preview: string;
  updatedAt: number;
  pendingApprovals: number;
}

export interface Message {
  id: string;
  chatId: string;
  fromType: "user" | "jolt" | "system";
  fromJoltId?: string;
  fromName?: string;
  fromAvatar?: AvatarSpec;
  toName?: string;
  content: string;
  kind: "text" | "handoff" | "activity" | "artifact" | "approval" | "diff" | "system";
  meta?: Record<string, unknown>;
  file?: { id: string; name: string; mime: string };
  createdAt: number;
}

export interface TaskView {
  id: string;
  joltId: string;
  chatId: string | null;
  title: string;
  status: "queued" | "working" | "needs_approval" | "blocked" | "done" | "failed" | "cancelled";
  effort: Effort;
  tier: Tier;
  progress: { step: number; total: number; label: string };
  activity: { at: number; text: string; kind?: string }[];
  result?: string;
  error?: string;
  modelUsed?: string;
  fallbacks?: string[];
  createdAt: number;
  startedAt?: number;
  endedAt?: number;
  parentTaskId?: string | null;
  depth: number;
  approvalId?: string | null;
  routineId?: string | null;
  toolCalls: { name: string; args: Record<string, unknown>; result?: string; at: number }[];
}

export interface ApprovalView {
  id: string;
  joltId: string;
  joltName?: string;
  joltAvatar?: AvatarSpec;
  taskId?: string | null;
  kind: string;
  title: string;
  detail: string;
  scopeNote?: string;
  status: "pending" | "allowed_once" | "always_allowed" | "denied" | "expired" | "failed";
  createdAt: number;
  expiresAt: number;
  decidedAt?: number;
  result?: string;
}

export interface RoutineView {
  id: string;
  joltId: string;
  joltName?: string;
  joltAvatar?: AvatarSpec;
  name: string;
  schedule: string;
  trigger: string;
  prompt: string;
  enabled: boolean;
  createdAt: number;
  lastRunAt?: number;
  nextRunAt?: number;
  runs: { id: string; at: number; status: "success" | "failed" | "running"; model?: string; seconds?: number; summary?: string; error?: string }[];
}

export interface ConnectorInstall {
  id: string;
  joltId: string;
  joltName?: string;
  connectorId: string;
  name: string;
  category: string;
  summary: string;
  status: "connected" | "needs_auth" | "revoked";
  scopes: string[];
  accountLabel: string;
  auth: "oauth" | "token" | "browser";
  authHint?: string;
  actions: string[];
}

export interface ConnectorDef {
  id: string;
  name: string;
  category: string;
  summary: string;
  auth: "oauth" | "token" | "browser";
  authHint?: string;
  scopes: string[];
  actions: string[];
  docsUrl?: string;
  env?: string[];
}

export interface SkillRec {
  id: string;
  name: string;
  category: string;
  summary: string;
  instructions: string;
  permissions: string[];
  safety: string;
  builtin: boolean;
  installs: number;
  installedFor?: { joltId: string; enabled: boolean }[];
}

export interface ProjectView {
  id: string;
  joltId: string;
  joltName?: string;
  name: string;
  entry: string;
  version: number;
  published: boolean;
  publishSlug?: string;
  shareSlug?: string;
  createdAt: number;
  updatedAt: number;
  files: { path: string; size: number }[];
  previewPath: string;
  publishedPath?: string | null;
  sharedPreviewPath?: string | null;
}

export interface FileView {
  id: string;
  joltId: string;
  joltName?: string;
  name: string;
  mime: string;
  size: number;
  kind: string;
  createdAt: number;
  updatedAt: number;
  published: boolean;
  sharedSlug?: string;
  versions: { at: number; size: number; note: string }[];
  url: string;
}

export interface PublicConfig {
  announcement: string;
  signupsOpen: boolean;
  maintenance: boolean;
  economy: {
    inviteRewardDays: number;
    invitesPerReward: number;
    creditsPerS2Day: number;
    dailyCreditReward: number;
    maxInvitesPerDay: number;
    signupCredits: number;
  };
  limits: Record<Tier, {
    label: string;
    modelName: string;
    jolts: number;
    parallelTasks: number;
    browsers: number;
    routines: number;
    connectors: number;
    memoryItems: number;
    dailyRequests: number;
    sandboxSeconds: number;
    allowMaxEffort: boolean;
  }>;
  templates: { slug: string; name: string; role: string; description: string; effort: Effort; avatar: AvatarSpec; skills: string[]; badge: string }[];
  connectors: ConnectorDef[];
  skills: SkillRec[];
  features: Record<string, boolean>;
  providersReady: Record<string, boolean>;
  browserReady: boolean;
  effortInfo?: Record<Effort, { label: string; description: string; credits: number; steps: number; budget: number; thinking: string }>;
  effortMeta?: { effort: Effort; label: string; cost: string }[];
  models?: {
    tiers: Record<Tier, { name: string; model: string; free: boolean; unlock?: string; chain: string[] }>;
    efforts: Record<Effort, { label: string; summary: string; credits: number; tier?: Tier }>;
  };
  achievements: { id: string; title: string; credits: number; description: string }[];
}

const TOKEN_KEY = "jolts.token";

export function getToken(): string {
  return localStorage.getItem(TOKEN_KEY) || "";
}
export function setToken(token: string): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const res = await fetch(path, { ...init, headers, credentials: "include" });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const body = json as { error?: string; code?: string } | null;
    throw new ApiError(res.status, body?.error || `Request failed (${res.status})`, body?.code);
  }
  return json as T;
}

export const api = {
  config: () => request<PublicConfig>("/api/public/config"),
  health: () => request<{ ok: boolean; browsers: { available: boolean; engine: string }; providers: Record<string, boolean> }>("/api/health"),

  signup: (body: { email: string; name: string; password: string; inviteCode?: string; acceptTerms: boolean }) =>
    request<{ token: string; user: Me }>("/api/auth/signup", { method: "POST", body: JSON.stringify(body) }),
  login: (body: { email: string; password: string }) => request<{ token: string; user: Me }>("/api/auth/login", { method: "POST", body: JSON.stringify(body) }),
  logout: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),
  me: () => request<{ user: Me; pendingInvites: number }>("/api/auth/me"),
  updateMe: (body: unknown) => request<{ user: Me }>("/api/auth/me", { method: "PATCH", body: JSON.stringify(body) }),
  forgot: (email: string) => request<{ ok: boolean; message: string; resetToken?: string }>("/api/auth/password/forgot", { method: "POST", body: JSON.stringify({ email }) }),
  reset: (token: string, password: string) => request<{ ok: boolean }>("/api/auth/password/reset", { method: "POST", body: JSON.stringify({ token, password }) }),
  deleteAccount: (password: string) => request<{ ok: boolean }>("/api/account", { method: "DELETE", body: JSON.stringify({ password }) }),

  onboarding: (specialistSlug: string, secondSpecialistSlug?: string) =>
    request<{ mainJolt: Jolt; specialists: Jolt[]; bonusCredits: number }>("/api/onboarding/complete", {
      method: "POST",
      body: JSON.stringify({ specialistSlug, secondSpecialistSlug }),
    }),

  jolts: () => request<{ jolts: Jolt[]; mainJoltId: string | null; tier: Tier; limits: PublicConfig["limits"][Tier] }>("/api/jolts"),
  jolt: (id: string) => request<{ jolt: Jolt; skills: { skillId: string; enabled: boolean; skill: SkillRec }[]; connectors: ConnectorInstall[]; memories: { id: string; content: string; kind: string }[]; computer: Jolt["computer"] & { profile: { exists: boolean; files: number; bytes: number } }; limits: PublicConfig["limits"][Tier] }>(`/api/jolts/${id}`),
  createJolt: (body: Partial<Jolt> & { templateSlug?: string }) => request<{ jolt: Jolt }>("/api/jolts", { method: "POST", body: JSON.stringify(body) }),
  updateJolt: (id: string, body: unknown) => request<{ jolt: Jolt }>(`/api/jolts/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteJolt: (id: string) => request<{ ok: boolean; mainJoltId: string }>(`/api/jolts/${id}`, { method: "DELETE" }),
  makeMain: (id: string) => request<{ ok: boolean; mainJoltId: string }>(`/api/jolts/${id}/make-main`, { method: "POST" }),
  regenerateAvatar: (id: string) => request<{ avatar: AvatarSpec }>(`/api/jolts/${id}/avatar/regenerate`, { method: "POST" }),
  shareTemplate: (id: string) => request<{ slug: string; path: string }>(`/api/jolts/${id}/share-template`, { method: "POST" }),

  chats: (q?: string) => request<{ chats: ChatSummary[] }>(`/api/chats${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  createChat: (body: { kind: "dm" | "group"; joltIds: string[] }) => request<{ chat: ChatSummary }>("/api/chats", { method: "POST", body: JSON.stringify(body) }),
  updateChat: (id: string, body: unknown) => request<{ chat: ChatSummary }>(`/api/chats/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteChat: (id: string) => request<{ ok: boolean }>(`/api/chats/${id}`, { method: "DELETE" }),
  messages: (chatId: string, since = 0) => request<{ chat: ChatSummary; messages: Message[]; tasks: TaskView[] }>(`/api/chats/${chatId}/messages?since=${since}`),
  send: (chatId: string, body: { content: string; effort: Effort; joltId?: string }) =>
    request<{ message: Message; task: TaskView | null; error: string | null }>(`/api/chats/${chatId}/messages`, { method: "POST", body: JSON.stringify(body) }),
  broadcast: (chatId: string, body: { content: string; effort: Effort; joltIds: string[] }) =>
    request<{ taskIds: string[]; failures: string[] }>(`/api/chats/${chatId}/broadcast`, { method: "POST", body: JSON.stringify(body) }),

  tasks: (params?: { joltId?: string; status?: string }) => {
    const q = new URLSearchParams();
    if (params?.joltId) q.set("joltId", params.joltId);
    if (params?.status) q.set("status", params.status);
    return request<{ tasks: TaskView[] }>(`/api/tasks?${q.toString()}`);
  },
  task: (id: string) => request<{ task: TaskView; approvals: ApprovalView[]; children: TaskView[] }>(`/api/tasks/${id}`),
  pauseTask: (id: string) => request<{ task: TaskView }>(`/api/tasks/${id}/pause`, { method: "POST" }),
  resumeTask: (id: string) => request<{ task: TaskView }>(`/api/tasks/${id}/resume`, { method: "POST" }),
  cancelTask: (id: string) => request<{ ok: boolean }>(`/api/tasks/${id}/cancel`, { method: "POST" }),
  fixTask: (id: string, error?: string) => request<{ task: TaskView }>(`/api/tasks/${id}/fix`, { method: "POST", body: JSON.stringify({ error }) }),

  approvals: (all = false) => request<{ approvals: ApprovalView[] }>(`/api/approvals${all ? "?all=1" : ""}`),
  decide: (id: string, decision: "once" | "always" | "deny") =>
    request<{ approval: ApprovalView }>(`/api/approvals/${id}/decide`, { method: "POST", body: JSON.stringify({ decision }) }),
  audit: () => request<{ entries: { id: string; action: string; summary: string; at: number; actorType: string }[] }>("/api/audit"),

  routines: () => request<{ routines: RoutineView[]; limits: PublicConfig["limits"][Tier] }>("/api/routines"),
  createRoutine: (body: unknown) => request<{ routine: RoutineView }>("/api/routines", { method: "POST", body: JSON.stringify(body) }),
  updateRoutine: (id: string, body: unknown) => request<{ routine: RoutineView }>(`/api/routines/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteRoutine: (id: string) => request<{ ok: boolean }>(`/api/routines/${id}`, { method: "DELETE" }),
  runRoutine: (id: string) => request<{ task: TaskView }>(`/api/routines/${id}/run`, { method: "POST" }),
  fireTrigger: (trigger: string) => request<{ fired: string[]; skipped: string[] }>(`/api/routines/trigger/${trigger}`, { method: "POST" }),

  connectors: () => request<{ catalogue: ConnectorDef[]; installs: ConnectorInstall[]; mcp: { id: string; name: string; url: string; tools: { name: string; description: string }[]; lastError?: string | null }[]; oauthReady: boolean }>("/api/connectors"),
  installConnector: (connectorId: string, joltId: string) => request<{ install: ConnectorInstall; note?: string }>("/api/connectors/install", { method: "POST", body: JSON.stringify({ connectorId, joltId }) }),
  connectorToken: (id: string, token: string, label?: string) => request<{ install: ConnectorInstall }>(`/api/connectors/${id}/token`, { method: "POST", body: JSON.stringify({ token, label }) }),
  revokeConnector: (id: string) => request<{ ok: boolean }>(`/api/connectors/${id}/revoke`, { method: "POST" }),
  googleStart: (connectorId: string, joltId: string) => request<{ url: string }>(`/api/connectors/oauth/google/start?connectorId=${connectorId}&joltId=${joltId}`),
  addMcp: (body: { name: string; url: string; token?: string }) => request<{ server: { id: string; name: string; tools: { name: string }[]; lastError?: string | null } }>("/api/mcp", { method: "POST", body: JSON.stringify(body) }),
  removeMcp: (id: string) => request<{ ok: boolean }>(`/api/mcp/${id}`, { method: "DELETE" }),

  skills: (q?: string, category?: string) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (category) p.set("category", category);
    return request<{ skills: SkillRec[]; categories: string[] }>(`/api/skills?${p.toString()}`);
  },
  createSkill: (body: unknown) => request<{ skill: SkillRec }>("/api/skills", { method: "POST", body: JSON.stringify(body) }),
  installSkill: (id: string, joltId: string, target: string) => request<{ ok: boolean; result: string }>(`/api/skills/${id}/install`, { method: "POST", body: JSON.stringify({ joltId, target }) }),
  toggleJoltSkill: (joltId: string, skillId: string, enabled: boolean) => request<{ ok: boolean }>(`/api/jolts/${joltId}/skills/${skillId}`, { method: "POST", body: JSON.stringify({ enabled }) }),
  removeJoltSkill: (joltId: string, skillId: string) => request<{ ok: boolean }>(`/api/jolts/${joltId}/skills/${skillId}`, { method: "DELETE" }),
  skillFromTask: (taskId: string) => request<{ skill: SkillRec; source: string }>(`/api/skills/from-task/${taskId}`, { method: "POST" }),

  memory: (joltId?: string) => request<{ memories: { id: string; content: string; kind: string; joltId: string | null; createdAt: number }[]; limits: PublicConfig["limits"][Tier] }>(`/api/memory${joltId ? `?joltId=${joltId}` : ""}`),
  addMemory: (body: { content: string; joltId: string | null; kind: string }) => request<{ memory: unknown }>("/api/memory", { method: "POST", body: JSON.stringify(body) }),
  updateMemory: (id: string, content: string) => request<{ memory: unknown }>(`/api/memory/${id}`, { method: "PATCH", body: JSON.stringify({ content }) }),
  deleteMemory: (id: string) => request<{ ok: boolean }>(`/api/memory/${id}`, { method: "DELETE" }),
  clearMemory: (joltId?: string) => request<{ ok: boolean }>(`/api/memory${joltId ? `?joltId=${encodeURIComponent(joltId)}` : ""}`, { method: "DELETE" }),

  files: (joltId?: string) => request<{ files: FileView[] }>(`/api/files${joltId ? `?joltId=${joltId}` : ""}`),
  file: (id: string) => request<{ file: FileView; text?: string }>(`/api/files/${id}`),
  saveFile: (id: string, content: string) => request<{ file: FileView }>(`/api/files/${id}`, { method: "PATCH", body: JSON.stringify({ content }) }),
  uploadFile: (body: { joltId: string; name: string; mime: string; dataBase64: string; kind?: string }) => request<{ file: FileView }>("/api/files", { method: "POST", body: JSON.stringify(body) }),

  projects: () => request<{ projects: ProjectView[] }>("/api/projects"),
  project: (id: string) => request<{ project: ProjectView; files: { path: string; content: string }[]; versions: { version: number; at: number; note: string }[] }>(`/api/projects/${id}`),
  createProject: (name: string, joltId: string) => request<{ project: ProjectView }>("/api/projects", { method: "POST", body: JSON.stringify({ name, joltId }) }),
  saveProjectFile: (id: string, path: string, content: string) => request<{ project: ProjectView; files: { path: string; content: string }[] }>(`/api/projects/${id}/file`, { method: "PUT", body: JSON.stringify({ path, content }) }),
  newProjectFile: (id: string, path: string, content: string) => request<{ files: { path: string; content: string }[] }>(`/api/projects/${id}/file`, { method: "POST", body: JSON.stringify({ path, content }) }),
  deleteProjectFile: (id: string, path: string) => request<{ ok: boolean; files: { path: string; content: string }[] }>(`/api/projects/${id}/file?path=${encodeURIComponent(path)}`, { method: "DELETE" }),
  searchReplace: (id: string, find: string, replace: string, path?: string) => request<{ changed: number; files: { path: string; content: string }[] }>(`/api/projects/${id}/search-replace`, { method: "POST", body: JSON.stringify({ find, replace, path }) }),
  runProject: (id: string) => request<{ ok: boolean; output: string; error?: string; ms: number }>(`/api/projects/${id}/run`, { method: "POST" }),
  projectVersions: (id: string) => request<{ versions: { version: number; at: number; note: string }[] }>(`/api/projects/${id}/versions`),
  restoreVersion: (id: string, version: number) => request<{ files: { path: string; content: string }[] }>(`/api/projects/${id}/restore`, { method: "POST", body: JSON.stringify({ version }) }),
  shareProject: (id: string) => request<{ path: string; slug: string }>(`/api/projects/${id}/share`, { method: "POST" }),
  publishProject: (id: string) => request<{ approvalId?: string; needsApproval?: boolean; published?: boolean; path?: string }>(`/api/projects/${id}/publish`, { method: "POST" }),
  unpublishProject: (id: string) => request<{ ok: boolean }>(`/api/projects/${id}/unpublish`, { method: "POST" }),
  publishFile: (id: string) => request<{ approvalId?: string; needsApproval?: boolean; path?: string }>(`/api/files/${id}/share`, { method: "POST" }),
  unshareFile: (id: string) => request<{ ok: boolean }>(`/api/files/${id}/unshare`, { method: "POST" }),
  deleteFile: (id: string) => request<{ ok: boolean }>(`/api/files/${id}`, { method: "DELETE" }),
  templates: () => request<{
    starters: { slug: string; name: string; role: string; description: string; effort: Effort; avatar: AvatarSpec; skills: string[]; badge?: string; shared: boolean }[];
    shared: { slug: string; name: string; role: string; description: string; effort: Effort; avatar: AvatarSpec; skills: string[]; shared: boolean; imports: number }[];
  }>("/api/templates"),
  pushGithub: (id: string, body: { repo: string; branch: string; message: string }) => request<{ ok: boolean; sha: string; url: string }>(`/api/projects/${id}/github/push`, { method: "POST", body: JSON.stringify(body) }),

  usage: () => request<{
    tier: Tier;
    limits: PublicConfig["limits"][Tier];
    usedToday: number;
    remainingToday: number;
    s2Until: number;
    s2Active: boolean;
    credits: number;
    invites: number;
    perJolt: { joltId: string; name: string; avatar: AvatarSpec; requests: number; tokens: number; tasksDone: number }[];
    byModel: Record<string, number>;
    queueDepth: number;
    providers: Record<string, boolean>;
  }>("/api/usage"),
  invites: () => request<{
    inviteCode: string;
    invites: { id: string; status: string; invitedName?: string; createdAt: number; rewardDays?: number; rewardCredits?: number; reason?: string }[];
    economy: PublicConfig["economy"];
    s2Until: number;
    credits: number;
    creditHistory: { id: string; delta: number; reason: string; balance: number; at: number; kind: string }[];
    inviteUrl: string;
    dailyRewardAvailable: boolean;
  }>("/api/invites"),
  claimDaily: () => request<{ credits: number; amount: number }>("/api/credits/daily", { method: "POST" }),
  redeemS2: (days: number) => request<{ ok: boolean; days: number; cost: number; s2Until: number; credits: number; tier: Tier }>("/api/credits/s2", { method: "POST", body: JSON.stringify({ days }) }),
  redeemInvite: (code: string) => request<{ ok: boolean; credits: number }>(`/api/invites/redeem/${encodeURIComponent(code)}`, { method: "POST" }),

  notifications: () => request<{ notifications: { id: string; title: string; body: string; kind: string; read: boolean; at: number }[] }>("/api/notifications"),
  readNotifications: () => request<{ ok: boolean }>("/api/notifications/read", { method: "POST" }),
  suggestions: () => request<{ suggestions: { id: string; title: string; body: string; actionType: string }[] }>("/api/suggestions"),
  dismissSuggestion: (id: string) => request<{ ok: boolean }>(`/api/suggestions/${id}/dismiss`, { method: "POST" }),
  report: (detail: string, category: string) => request<{ ok: boolean }>("/api/report", { method: "POST", body: JSON.stringify({ detail, category }) }),

  adminStats: () => request<Record<string, unknown>>("/api/admin/stats"),
  adminUsers: (q?: string) => request<{ users: Me[] }>(`/api/admin/users${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  adminSuspend: (id: string, suspended: boolean) => request<{ ok: boolean }>(`/api/admin/users/${id}/suspend`, { method: "POST", body: JSON.stringify({ suspended }) }),
  adminTier: (id: string, days: number) => request<{ ok: boolean }>(`/api/admin/users/${id}/tier`, { method: "POST", body: JSON.stringify({ days }) }),
  adminCredits: (id: string, delta: number, reason: string) => request<{ ok: boolean }>(`/api/admin/users/${id}/credits`, { method: "POST", body: JSON.stringify({ delta, reason }) }),
  adminAnnounce: (text: string) => request<{ ok: boolean }>("/api/admin/announcement", { method: "POST", body: JSON.stringify({ text }) }),
  adminSettings: (body: unknown) => request<{ ok: boolean }>("/api/admin/settings", { method: "PATCH", body: JSON.stringify(body) }),
  adminResolveReport: (id: string) => request<{ ok: boolean }>(`/api/admin/reports/${id}/resolve`, { method: "POST" }),
};

export function wsTicket(): string {
  return getToken();
}

export function connectBrowserSocket(joltId: string, onMessage: (msg: Record<string, unknown>) => void): WebSocket | null {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(`${proto}//${location.host}/ws/browser?joltId=${encodeURIComponent(joltId)}&token=${encodeURIComponent(getToken())}`);
  ws.onmessage = (ev) => {
    try {
      onMessage(JSON.parse(String(ev.data)) as Record<string, unknown>);
    } catch {
      /* ignore */
    }
  };
  return ws;
}

export function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function relativeTime(ts: number): string {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

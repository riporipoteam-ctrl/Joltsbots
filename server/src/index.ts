import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { type Request, type Response, type NextFunction } from "express";
import http from "node:http";
import { WebSocketServer } from "ws";
import {
  AVATAR_ACCESSORIES,
  AVATAR_CHARACTERS,
  AVATAR_COLORS,
  BUILTIN_SKILLS,
  CONNECTORS,
  ECONOMY_DEFAULTS,
  EFFORT_INFO,
  EFFORT_META_HELP,
  TEMPLATES,
  TIERS,
  randomAvatar,
  type AvatarSpec,
  type Effort,
  type Tier,
} from "./catalog.ts";
import {
  DATA_DIR,
  HttpError,
  asInt,
  asString,
  bearerToken,
  cleanPath,
  clientIp,
  dayKey,
  makeInviteCode,
  middlewareRateLimit,
  mimeFor,
  now,
  parseCookies,
  rateLimit,
  safeJson,
  toBool,
  truncate,
} from "./util.ts";
import { decryptSecret, encryptSecret, hashPassword, randomToken, sha256, verifyPassword } from "./crypto.ts";
import {
  addAudit,
  addCredits,
  addNotification,
  createJolt,
  createSession,
  createUser,
  economy,
  ensureMainJolt,
  featureFlag,
  getEffectiveTier,
  grantS2,
  joltById,
  joltsOf,
  listProjectFiles,
  newId,
  persist,
  promptCost,
  publicJolt,
  publicUser,
  readFileText,
  registerDailyUsage,
  resetStateForTests,
  revokeSession,
  settings,
  state,
  tierLimits,
  todayUsageCount,
  updateFileContent,
  userByEmail,
  userById,
  userBySessionToken,
  verifyUserPassword,
  writeFileBlob,
  writeProjectFile,
  type Approval,
  type Chat,
  type Jolt,
  type Project,
  type Task,
  type User,
} from "./db.ts";
import { extractJson, providerStatus, quickComplete, queue, runModel } from "./router.ts";
import { publicModelInfo } from "./providers.ts";
import {
  cancelTask,
  createTask,
  makeApproval,
  pauseTask,
  pendingApprovals,
  resolveApproval as resolveApprovalDecision,
  resumeTask,
  scheduleTaskRun,
  wakeJoltComputer,
} from "./engine.ts";
import * as browserRuntime from "./browser.ts";
import { exchangeGoogleCode, googleUserEmail } from "./connectors.ts";
import { createRoutine, deleteRoutine, fireRoutine, fireTriggers, listRoutines, tickRoutines, updateRoutine } from "./routines.ts";
import { runSandbox } from "./sandbox.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const PUBLIC_BASE = (process.env.PUBLIC_BASE_URL || process.env.APP_BASE_URL || "").replace(/\/+$/, "");

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", true);
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Permissions-Policy", "camera=(), geolocation=(), microphone=(self)");
  next();
});

const JSON_LIMIT = "12mb";
app.use((req, res, next) => {
  const start = Date.now();
  if (req.path.startsWith("/api/")) {
    res.on("finish", () => {
      if (res.statusCode >= 500) console.error(`[api] ${req.method} ${req.path} → ${res.statusCode} (${Date.now() - start}ms)`);
    });
  }
  next();
});
app.use(express.json({ limit: JSON_LIMIT }));
app.use(express.urlencoded({ extended: false, limit: "1mb" }));

// ---------------------------------------------------------------------------
// SSE live channel — pushes a tick so open clients refresh live state.
// ---------------------------------------------------------------------------
const sseClients = new Set<Response>();
app.get("/api/events", (req, res) => {
  const user = authUser(req);
  if (!user) {
    res.status(401).end();
    return;
  }
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.write(`event: hello\ndata: {"at":${now()}}\n\n`);
  sseClients.add(res);
  req.on("close", () => sseClients.delete(res));
});
setInterval(() => {
  for (const c of sseClients) {
    try {
      c.write(`event: tick\ndata: {"at":${now()}}\n\n`);
    } catch {
      sseClients.delete(c);
    }
  }
}, 1800).unref?.();

// ---------------------------------------------------------------------------
// Auth helpers
// ---------------------------------------------------------------------------
function ipHash(req: Request): string {
  return sha256(clientIp(req));
}

function authUser(req: Request): User | undefined {
  const header = bearerToken(req);
  if (header) {
    const u = userBySessionToken(header);
    if (u) return u;
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies.jolts_session) return userBySessionToken(cookies.jolts_session);
  return undefined;
}

function requireUser(req: Request): User {
  const u = authUser(req);
  if (!u) throw new HttpError(401, "Sign in to continue.");
  if (u.suspended) throw new HttpError(403, "This account is suspended. Contact the operator through Report a problem.");
  u.lastActiveAt = now();
  return u;
}

function requireAdmin(req: Request): User {
  const u = requireUser(req);
  if (!u.isAdmin) throw new HttpError(403, "Admin only.");
  return u;
}

function setSessionCookie(res: Response, token: string): void {
  res.setHeader("Set-Cookie", `jolts_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}${PUBLIC_BASE.startsWith("https") || process.env.COOKIE_SECURE === "1" ? "; Secure" : ""}`);
}

function ensureSeeded(): void {
  // Builtin skills live in the global skills table (userId=null).
  for (const def of BUILTIN_SKILLS) {
    const existing = state.skills.find((s) => s.id === def.id && s.userId === null);
    if (!existing) {
      state.skills.push({
        id: def.id,
        userId: null,
        name: def.name,
        category: def.category,
        summary: def.summary,
        instructions: def.instructions,
        permissions: def.permissions,
        safety: def.safety,
        builtin: true,
        installs: 0,
        createdAt: now(),
      });
    }
  }
  // Admin bootstrap from env.
  const adminEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  if (adminEmail && !userByEmail(adminEmail)) {
    try {
      createUser({ email: adminEmail, name: "Operator", password: process.env.ADMIN_PASSWORD || randomToken(24), isAdmin: true, skipPassword: true });
      const u = userByEmail(adminEmail)!;
      u.isAdmin = true;
      addCredits(u.id, 100, "Operator bootstrap");
      grantS2(u.id, 365, "Operator bootstrap");
    } catch (err) {
      console.warn("[seed] admin bootstrap failed:", err);
    }
  }
  if (!state.users.some((u) => u.isAdmin)) {
    // First registered user becomes admin only if no ADMIN_EMAIL is configured.
  }
  persist();
}
ensureSeeded();

// ===========================================================================
// PUBLIC
// ===========================================================================
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    time: now(),
    browsers: browserRuntime.browserRuntimeStatus(),
    providers: providerStatus(),
    flags: settings().flags,
    version: "1.0.0",
  });
});

app.get("/api/public/config", (_req, res) => {
  res.json({
    announcement: settings().announcement || "",
    signupsOpen: settings().signupsOpen !== false,
    maintenance: settings().maintenance === true,
    economy: economy(),
    limits: TIERS,
    models: publicModelInfo(),
    effortInfo: EFFORT_INFO,
    effortMeta: EFFORT_META_HELP,
    templates: TEMPLATES.map((t) => ({ slug: t.slug, name: t.name, role: t.role, description: t.description, effort: t.effort, avatar: t.avatar, skills: t.skills, badge: (t as { badge?: string }).badge || "" })),
    connectors: CONNECTORS,
    skills: state.skills.filter((s) => s.builtin || s.userId === null).map(publicSkill),
    features: settings().flags,
    providersReady: providerStatus(),
    browserReady: Boolean(browserRuntime.browserRuntimeStatus().available),
    achievements: ACHIEVEMENTS.map((a) => ({ id: a.id, title: a.title, credits: a.credits, description: a.description })),
  });
});

// ---------------------------------------------------------------------------
// Templates gallery (public)
// ---------------------------------------------------------------------------
app.get("/api/templates", (_req, res) => {
  const shared = state.templates.map((t) => ({ slug: `shared-${t.slug}`, name: t.name, role: (t.payload.role as string) || "Specialist", description: (t.payload.description as string) || "Shared jolt template", effort: (t.payload.effort as string) || "medium", avatar: t.payload.avatar, skills: (t.payload.skills as string[]) || [], shared: true, imports: t.imports }));
  res.json({ starters: TEMPLATES.map((t) => ({ slug: t.slug, name: t.name, role: t.role, description: t.description, effort: t.effort, avatar: t.avatar, skills: t.skills, badge: (t as { badge?: string }).badge || "", shared: false })), shared });
});

function templatePayload(slug: string): { name: string; role: string; description: string; instructions: string; personality: string; effort: Effort; tier: Tier; avatar: AvatarSpec; skills: string[] } | null {
  if (slug.startsWith("shared-")) {
    const rec = state.templates.find((t) => `shared-${t.slug}` === slug);
    if (!rec) return null;
    const p = rec.payload as Record<string, unknown>;
    return {
      name: rec.name,
      role: String(p.role || "Specialist"),
      description: String(p.description || ""),
      instructions: String(p.instructions || ""),
      personality: String(p.personality || ""),
      effort: (p.effort as Effort) || "medium",
      tier: "s1",
      avatar: (p.avatar as AvatarSpec) || randomAvatar(),
      skills: (p.skills as string[]) || [],
    };
  }
  const t = TEMPLATES.find((x) => x.slug === slug);
  if (!t) return null;
  return {
    name: t.name,
    role: t.role,
    description: t.description,
    instructions: t.instructions,
    personality: t.personality,
    effort: t.effort as Effort,
    tier: t.tier as Tier,
    avatar: t.avatar as unknown as AvatarSpec,
    skills: [...t.skills],
  };
}

// ===========================================================================
// AUTH
// ===========================================================================
app.post("/api/auth/signup", middlewareRateLimit(12, 10 * 60_000, "signup"), (req, res) => {
  if (settings().signupsOpen === false) throw new HttpError(403, "New signups are paused right now.");
  const { email, name, password, inviteCode, acceptTerms } = req.body || {};
  if (!toBool(acceptTerms)) throw new HttpError(400, "You must accept the Terms and Privacy Policy to sign up.");
  const lowerInvite = typeof inviteCode === "string" ? inviteCode.trim().toUpperCase() : "";
  const inviterUser = lowerInvite ? state.users.find((u) => u.inviteCode === lowerInvite) : undefined;
  if (lowerInvite && !inviterUser) throw new HttpError(400, "That invite code doesn't exist.");
  const ph = ipHash(req);
  const recentFromIp = state.users.filter((u) => u.lastIpHash === ph && u.createdAt > now() - 86400000).length;
  const isAdminBootstrap = !state.users.length && process.env.ADMIN_EMAIL && String(email || "").trim().toLowerCase() === process.env.ADMIN_EMAIL.trim().toLowerCase();
  if (recentFromIp >= economy().dailySignupPerIphash && !isAdminBootstrap) {
    throw new HttpError(429, "Too many accounts created from this network today. Try again tomorrow.");
  }
  const user = createUser({
    email: String(email || ""),
    name: String(name || ""),
    password: String(password || ""),
    invitedBy: inviterUser ? inviterUser.id : null,
    invitedByCode: inviterUser ? inviterUser.inviteCode : null,
    ipHash: ph,
  });
  if (!state.users.some((u) => u.isAdmin)) user.isAdmin = true; // first user is the operator
  if (inviterUser && inviterUser.email.toLowerCase() !== user.email.toLowerCase()) {
    trySettleInvite(user);
  }
  const token = createSession(user.id, req.headers["user-agent"], ph);
  setSessionCookie(res, token);
  persist(true);
  res.json({ token, user: publicUser(user) });
});

app.post("/api/auth/login", middlewareRateLimit(30, 10 * 60_000, "login"), (req, res) => {
  const { email, password } = req.body || {};
  const user = userByEmail(String(email || ""));
  if (!user || !verifyUserPassword(user, String(password || ""))) {
    throw new HttpError(401, "Email or password is incorrect.");
  }
  if (user.suspended) throw new HttpError(403, "This account is suspended.");
  const token = createSession(user.id, req.headers["user-agent"], ipHash(req));
  setSessionCookie(res, token);
  persist();
  res.json({ token, user: publicUser(user) });
});

app.post("/api/auth/logout", (req, res) => {
  const token = bearerToken(req) || parseCookies(req.headers.cookie).jolts_session;
  if (token) revokeSession(token);
  res.setHeader("Set-Cookie", "jolts_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
  res.json({ ok: true });
});

app.get("/api/auth/me", (req, res) => {
  const user = requireUser(req);
  res.json({ user: publicUser(user), pendingInvites: state.invites.filter((i) => i.inviterId === user.id && i.status === "pending").length });
});

app.patch("/api/auth/me", (req, res) => {
  const user = requireUser(req);
  const body = req.body || {};
  if (typeof body.name === "string" && body.name.trim()) user.name = body.name.trim().slice(0, 80);
  if (typeof body.password === "string" && body.password.length >= 8) user.passwordHash = hashPassword(body.password);
  if (body.settings && typeof body.settings === "object") {
    const s = body.settings as Record<string, unknown>;
    if (s.theme === "dark" || s.theme === "light") user.settings.theme = s.theme;
    if (s.motion === "system" || s.motion === "reduce") user.settings.motion = s.motion;
    if (s.transparency === "system" || s.transparency === "reduce") user.settings.transparency = s.transparency;
    if (typeof s.notifications === "boolean") user.settings.notifications = s.notifications;
    if (typeof s.publicProfile === "boolean") user.settings.publicProfile = s.publicProfile;
    if (s.defaultEffort && ["low", "medium", "high", "max"].includes(String(s.defaultEffort))) {
      user.settings.defaultEffort = s.defaultEffort as Effort;
    }
    if (s.autoApprove && typeof s.autoApprove === "object") {
      for (const k of Object.keys(user.settings.autoApprove)) {
        if (typeof (s.autoApprove as Record<string, unknown>)[k] === "boolean") {
          (user.settings.autoApprove as unknown as Record<string, boolean>)[k] = Boolean((s.autoApprove as Record<string, unknown>)[k]);
        }
      }
    }
  }
  persist();
  res.json({ user: publicUser(user) });
});

app.post("/api/auth/password/forgot", middlewareRateLimit(8, 15 * 60_000, "forgot"), (req, res) => {
  const user = userByEmail(String(req.body?.email || ""));
  let resetToken: string | undefined;
  if (user) {
    resetToken = randomToken(24);
    state.passwordResets.push({ tokenHash: sha256(resetToken), userId: user.id, expiresAt: now() + 30 * 60_000 });
    persist();
  }
  // No email provider is wired up by default; when SMTP/Resend isn't configured the
  // reset token is returned directly so self-hosters can still recover accounts.
  const direct = !process.env.RESEND_API_KEY && resetToken;
  res.json({
    ok: true,
    message: direct ? "Email delivery is not configured on this server; use the reset token below on the reset page." : "If that email exists, a reset link has been sent.",
    resetToken: direct ? resetToken : undefined,
  });
});

app.post("/api/auth/password/reset", (req, res) => {
  const token = String(req.body?.token || "");
  const password = String(req.body?.password || "");
  if (password.length < 8) throw new HttpError(400, "Password must be at least 8 characters.");
  const hash = sha256(token);
  const rec = state.passwordResets.find((p) => p.tokenHash === hash && p.expiresAt > now());
  if (!rec) throw new HttpError(400, "That reset token is invalid or expired.");
  const user = userById(rec.userId);
  if (!user) throw new HttpError(404, "Account not found.");
  user.passwordHash = hashPassword(password);
  state.passwordResets = state.passwordResets.filter((p) => p !== rec);
  state.sessions = state.sessions.filter((s) => s.userId !== user.id);
  persist();
  res.json({ ok: true });
});

app.get("/api/account/export", (req, res) => {
  const user = requireUser(req);
  const jolts = joltsOf(user.id);
  const joltIds = new Set(jolts.map((j) => j.id));
  const chatIds = new Set(state.chats.filter((c) => c.userId === user.id).map((c) => c.id));
  const exportData = {
    exportedAt: new Date().toISOString(),
    account: publicUser(user),
    jolts,
    chats: state.chats.filter((c) => c.userId === user.id),
    messages: state.messages.filter((m) => chatIds.has(m.chatId)),
    tasks: state.tasks.filter((t) => t.userId === user.id),
    approvals: state.approvals.filter((a) => a.userId === user.id),
    routines: state.routines.filter((r) => r.userId === user.id),
    memories: state.memories.filter((m) => m.userId === user.id),
    files: Object.values(state.files).filter((f) => f.rec.userId === user.id).map((f) => f.rec),
    projects: state.projects.filter((p) => p.userId === user.id).map((p) => ({ ...p, files: state.projectFiles && listProjectFiles(p.id) })),
    connectors: state.connectors.filter((c) => c.userId === user.id).map(({ credentialEnc: _c, ...rest }) => rest),
    skills: state.joltSkills.filter((s) => s.userId === user.id),
    credits: state.credits.filter((c) => c.userId === user.id),
    invites: state.invites.filter((i) => i.inviterId === user.id || i.inviteeId === user.id),
    usage: state.usage.filter((u) => u.userId === user.id),
    audit: state.audit.filter((a) => a.userId === user.id),
    joltIds: [...joltIds],
  };
  addAudit(user.id, "account.exported", "Exported account data");
  res.setHeader("Content-Disposition", `attachment; filename="jolts-export-${dayKey()}.json"`);
  res.json(exportData);
});

app.delete("/api/account", (req, res) => {
  const user = requireUser(req);
  const password = String(req.body?.password || "");
  if (!verifyUserPassword(user, password)) throw new HttpError(403, "Password is incorrect.");
  deleteAccount(user);
  res.json({ ok: true });
});

function deleteAccount(user: User): void {
  const uid = user.id;
  for (const j of state.jolts.filter((j) => j.userId === uid)) browserRuntime.clearJoltProfile(uid, j.id);
  state.users = state.users.filter((u) => u.id !== uid);
  state.sessions = state.sessions.filter((s) => s.userId !== uid);
  state.jolts = state.jolts.filter((j) => j.userId !== uid);
  const chatIds = new Set(state.chats.filter((c) => c.userId === uid).map((c) => c.id));
  state.chats = state.chats.filter((c) => c.userId !== uid);
  state.messages = state.messages.filter((m) => !chatIds.has(m.chatId));
  state.tasks = state.tasks.filter((t) => t.userId !== uid);
  state.approvals = state.approvals.filter((a) => a.userId !== uid);
  state.routines = state.routines.filter((r) => r.userId !== uid);
  state.memories = state.memories.filter((m) => m.userId !== uid);
  for (const [id, f] of Object.entries(state.files)) {
    if (f.rec.userId === uid) {
      delete state.files[id];
      delete state.fileBlobs[id];
    }
  }
  state.projects = state.projects.filter((p) => p.userId !== uid);
  state.connectors = state.connectors.filter((c) => c.userId !== uid);
  state.joltSkills = state.joltSkills.filter((s) => s.userId !== uid);
  state.skills = state.skills.filter((s) => s.userId !== uid);
  state.credits = state.credits.filter((c) => c.userId !== uid);
  state.invites = state.invites.filter((i) => i.inviterId !== uid && i.inviteeId !== uid);
  state.usage = state.usage.filter((u) => u.userId !== uid);
  state.notifications = state.notifications.filter((n) => n.userId !== uid);
  state.suggestions = state.suggestions.filter((s) => s.userId !== uid);
  state.mcp = state.mcp.filter((m) => m.userId !== uid);
  state.templates = state.templates.filter((t) => t.userId !== uid);
  delete state.daily[uid];
  delete state.providerKeys[uid];
  persist();
}

// ===========================================================================
// ONBOARDING
// ===========================================================================
const ACHIEVEMENTS = [
  { id: "onboarding", title: "Set up your team", credits: ECONOMY_DEFAULTS.onboardingCredits, description: "Finish onboarding: main jolt + a specialist." },
  { id: "first_task", title: "First task done", credits: ECONOMY_DEFAULTS.firstRoutineCredits, description: "Complete your first task." },
  { id: "first_routine", title: "First routine", credits: ECONOMY_DEFAULTS.firstRoutineCredits, description: "Create a routine." },
  { id: "first_project", title: "First project", credits: ECONOMY_DEFAULTS.firstProjectCredits, description: "Create a coding project." },
  { id: "first_connector", title: "First connector", credits: 5, description: "Connect a tool for a jolt." },
  { id: "install_skill", title: "Skill installed", credits: ECONOMY_DEFAULTS.installSkillCredits, description: "Install a skill pack." },
];

function awardOnce(userId: string, key: string): number {
  const user = userById(userId);
  if (!user) return 0;
  if (user.onboarding[key]) return 0;
  user.onboarding[key] = true;
  const ach = ACHIEVEMENTS.find((a) => a.id === key);
  if (!ach) return 0;
  addCredits(userId, ach.credits, `Earned: ${ach.title}`, "earn");
  return ach.credits;
}

app.post("/api/onboarding/complete", (req, res) => {
  const user = requireUser(req);
  const { specialistSlug, secondSpecialistSlug } = req.body || {};
  const main = ensureMainJolt(user);
  if (!main.instructions) main.instructions = TEMPLATES[0]!.instructions;
  const created: Jolt[] = [];
  const slugs: string[] = [String(specialistSlug || "researcher")];
  if (secondSpecialistSlug) slugs.push(String(secondSpecialistSlug));
  for (const slug of slugs) {
    const p = templatePayload(slug);
    if (!p) continue;
    if (joltsOf(user.id).length >= tierLimits(getEffectiveTier(user)).jolts) break;
    try {
      const j = createJolt({
        userId: user.id,
        name: p.name,
        role: p.role,
        instructions: p.instructions,
        personality: p.personality,
        effortDefault: p.effort,
        avatar: p.avatar,
        templateSlug: slug,
        skills: p.skills,
      });
      created.push(j);
    } catch {
      /* jolt limit hit: stop quietly */
    }
  }
  user.settings.onboarded = true;
  const bonus = awardOnce(user.id, "onboarding");
  state.suggestions.push({
    id: newId("sug"),
    userId: user.id,
    title: "Create a morning routine for your main jolt",
    body: "Your main jolt can summarize mail and calendar every morning. Routines run on a schedule and show their usage per run.",
    actionType: "routine",
    dismissedAt: null,
    createdAt: now(),
  });
  state.suggestions.push({
    id: newId("sug"),
    userId: user.id,
    title: "Try a coding project with live preview",
    body: "Ask Site Builder to make a one-page site — it appears in Projects with live preview and an in-app editor. No copying code out needed.",
    actionType: "none",
    dismissedAt: null,
    createdAt: now(),
  });
  persist();
  res.json({ mainJolt: publicJolt(main), specialists: created.map(publicJolt), bonusCredits: bonus, user: publicUser(user) });
});

// ===========================================================================
// JOLTS
// ===========================================================================
app.get("/api/jolts", (req, res) => {
  const user = requireUser(req);
  const jolts = joltsOf(user.id).map(publicJolt);
  res.json({ jolts, mainJoltId: user.mainJoltId, tier: getEffectiveTier(user), limits: tierLimits(getEffectiveTier(user)) });
});

app.post("/api/jolts", (req, res) => {
  const user = requireUser(req);
  const body = req.body || {};
  let template: ReturnType<typeof templatePayload> = null;
  if (body.templateSlug) template = templatePayload(String(body.templateSlug));
  const j = createJolt({
    userId: user.id,
    name: String(body.name || template?.name || "New jolt"),
    role: String(body.role || template?.role || "Specialist"),
    instructions: String(body.instructions ?? template?.instructions ?? ""),
    personality: String(body.personality ?? template?.personality ?? "Helpful, concise, proactive."),
    tier: body.tier === "s2" && getEffectiveTier(user) === "s2" ? "s2" : "s1",
    effortDefault: (["low", "medium", "high", "max"].includes(String(body.effortDefault)) ? String(body.effortDefault) : "medium") as Effort,
    avatar: body.avatar || template?.avatar || randomAvatar(),
    templateSlug: body.templateSlug ? String(body.templateSlug) : undefined,
    skills: template?.skills || [],
  });
  res.json({ jolt: publicJolt(j) });
});

function ownedJolt(req: Request): { user: User; jolt: Jolt } {
  const user = requireUser(req);
  const jolt = joltById(user.id, String(req.params.id));
  if (!jolt) throw new HttpError(404, "Jolt not found.");
  return { user, jolt };
}

app.get("/api/jolts/:id", (req, res) => {
  const { user, jolt } = ownedJolt(req);
  res.json({
    jolt: publicJolt(jolt),
    skills: state.joltSkills.filter((js) => js.joltId === jolt.id).map((js) => ({ ...js, skill: publicSkill(state.skills.find((s) => s.id === js.skillId)!) })),
    connectors: state.connectors.filter((c) => c.joltId === jolt.id).map(publicConnectorInstall),
    memories: state.memories.filter((m) => m.userId === user.id && m.joltId === jolt.id),
    computer: { ...jolt.computer, runtime: browserRuntime.browserRuntimeStatus(), profile: browserRuntime.exportProfileInfo(user.id, jolt.id) },
    limits: tierLimits(getEffectiveTier(user)),
  });
});

app.patch("/api/jolts/:id", (req, res) => {
  const { user, jolt } = ownedJolt(req);
  const b = req.body || {};
  if (typeof b.name === "string" && b.name.trim()) jolt.name = b.name.trim().slice(0, 40);
  if (typeof b.role === "string") jolt.role = b.role.slice(0, 60);
  if (typeof b.instructions === "string") jolt.instructions = b.instructions.slice(0, 8000);
  if (typeof b.personality === "string") jolt.personality = b.personality.slice(0, 500);
  if (b.effortDefault && ["low", "medium", "high", "max"].includes(String(b.effortDefault))) {
    jolt.effortDefault = b.effortDefault as Effort;
  }
  if (b.tier && ["s1", "s2"].includes(String(b.tier))) {
    jolt.tier = b.tier === "s2" && getEffectiveTier(user) === "s2" ? "s2" : "s1";
  }
  if (typeof b.pinned === "boolean") jolt.pinned = b.pinned;
  if (b.approvalRules && typeof b.approvalRules === "object") {
    for (const k of Object.keys(jolt.approvalRules)) {
      if (typeof (b.approvalRules as Record<string, unknown>)[k] === "boolean") {
        (jolt.approvalRules as unknown as Record<string, boolean>)[k] = Boolean((b.approvalRules as Record<string, unknown>)[k]);
      }
    }
  }
  if (b.avatar && typeof b.avatar === "object") {
    const av = b.avatar as AvatarSpec;
    if (av.type === "photo") {
      const fid = String(av.fileId || "");
      const f = state.files[fid];
      if (!f || f.rec.userId !== user.id) throw new HttpError(400, "Uploaded image not found.");
      jolt.avatar = { type: "photo", fileId: fid };
    } else {
      const spec: AvatarSpec = {
        type: "character",
        character: Math.abs(Math.trunc(Number(av.character) || 0)) % AVATAR_CHARACTERS.length,
        color: AVATAR_COLORS.includes(String(av.color) as (typeof AVATAR_COLORS)[number]) ? av.color : "#7C5CFF",
        accent: AVATAR_COLORS.includes(String(av.accent) as (typeof AVATAR_COLORS)[number]) ? av.accent : "#38BDF8",
        accessory: AVATAR_ACCESSORIES.includes(String(av.accessory) as (typeof AVATAR_ACCESSORIES)[number]) ? av.accessory : "none",
        seed: Number(av.seed) || Math.floor(Math.random() * 1e9),
      };
      jolt.avatar = spec;
    }
    jolt.color = jolt.avatar.color || "#7C5CFF";
  }
  jolt.updatedAt = now();
  // Chat titles follow the jolt's name so everything stays consistent everywhere.
  for (const chat of state.chats.filter((c) => c.userId === user.id && c.kind === "dm" && c.joltIds[0] === jolt.id)) {
    chat.title = jolt.name;
  }
  addAudit(user.id, "jolt.updated", `Updated jolt "${jolt.name}"`, { joltId: jolt.id });
  persist();
  res.json({ jolt: publicJolt(jolt) });
});

app.delete("/api/jolts/:id", (req, res) => {
  const { user, jolt } = ownedJolt(req);
  if (state.jolts.filter((j) => j.userId === user.id).length <= 1) {
    throw new HttpError(400, "You need at least one jolt. This is your main jolt.");
  }
  browserRuntime.clearJoltProfile(user.id, jolt.id);
  state.jolts = state.jolts.filter((j) => j.id !== jolt.id);
  const chatsToDrop = state.chats.filter((c) => c.userId === user.id && (c.kind === "dm" ? c.joltIds[0] === jolt.id : c.joltIds.includes(jolt.id)));
  for (const c of chatsToDrop) {
    if (c.kind === "group") {
      c.joltIds = c.joltIds.filter((id) => id !== jolt.id);
      if (c.joltIds.length) continue;
    }
    state.chats = state.chats.filter((x) => x.id !== c.id);
    state.messages = state.messages.filter((m) => m.chatId !== c.id);
  }
  state.tasks = state.tasks.filter((t) => t.joltId !== jolt.id || ["done", "failed", "cancelled"].includes(t.status));
  for (const t of state.tasks) {
    if (t.joltId === jolt.id) {
      t.status = "cancelled";
      t.endedAt = now();
    }
  }
  state.connectors = state.connectors.filter((c) => c.joltId !== jolt.id);
  state.joltSkills = state.joltSkills.filter((s) => s.joltId !== jolt.id);
  state.routines = state.routines.filter((r) => r.joltId !== jolt.id);
  if (user.mainJoltId === jolt.id) {
    const next = state.jolts.find((j) => j.userId === user.id);
    if (next) {
      next.isMain = true;
      user.mainJoltId = next.id;
    }
  }
  addAudit(user.id, "jolt.deleted", `Deleted jolt "${jolt.name}"`, {});
  persist();
  res.json({ ok: true, mainJoltId: user.mainJoltId });
});

app.post("/api/jolts/:id/make-main", (req, res) => {
  const { user, jolt } = ownedJolt(req);
  for (const j of joltsOf(user.id)) j.isMain = false;
  jolt.isMain = true;
  user.mainJoltId = jolt.id;
  addAudit(user.id, "jolt.main", `${jolt.name} is now the main jolt`);
  persist();
  res.json({ ok: true, mainJoltId: jolt.id });
});

app.post("/api/jolts/:id/avatar/regenerate", (req, res) => {
  const { user, jolt } = ownedJolt(req);
  const rng = Math.random;
  const color = AVATAR_COLORS[Math.floor(rng() * AVATAR_COLORS.length)];
  jolt.avatar = {
    type: "character",
    character: Math.floor(rng() * AVATAR_CHARACTERS.length),
    color,
    accent: AVATAR_COLORS[(AVATAR_COLORS.indexOf(color!) + 1 + Math.floor(rng() * 5)) % AVATAR_COLORS.length],
    accessory: AVATAR_ACCESSORIES[Math.floor(rng() * AVATAR_ACCESSORIES.length)],
    seed: Math.floor(rng() * 1e9),
  };
  jolt.color = jolt.avatar.color || "#7C5CFF";
  addAudit(user.id, "avatar.regenerated", `Regenerated avatar for ${jolt.name}`, { joltId: jolt.id });
  persist();
  res.json({ avatar: jolt.avatar });
});

app.post("/api/jolts/:id/share-template", (req, res) => {
  const { user, jolt } = ownedJolt(req);
  // Strips private memory, secrets, logins and private files by construction:
  // only the persona (name, role, instructions, personality, effort, avatar, skill ids) is copied.
  const slug = newId("tpl").slice(-8).toLowerCase();
  state.templates.push({
    slug,
    userId: user.id,
    sourceJoltId: jolt.id,
    name: jolt.name,
    payload: {
      role: jolt.role,
      description: `${jolt.role} — shared template`,
      instructions: jolt.instructions,
      personality: jolt.personality,
      effort: jolt.effortDefault,
      avatar: jolt.avatar,
      skills: jolt.skills,
    },
    createdAt: now(),
    imports: 0,
  });
  addAudit(user.id, "jolt.shared_template", `Shared "${jolt.name}" as a template`, { slug });
  persist();
  res.json({ slug: `shared-${slug}`, path: `/templates/shared-${slug}` });
});

// ===========================================================================
// CHATS & MESSAGES
// ===========================================================================
function chatView(userId: string, chat: Chat) {
  const jolts = chat.joltIds.map((id) => joltById(userId, id)).filter(Boolean) as Jolt[];
  const lastMsg = state.messages.filter((m) => m.chatId === chat.id).slice(-1)[0];
  const pending = state.approvals.filter((a) => a.chatId === chat.id && a.status === "pending").length;
  return {
    id: chat.id,
    kind: chat.kind,
    title: chat.title,
    pinned: chat.pinned,
    joltIds: chat.joltIds,
    jolts: jolts.map((j) => ({ id: j.id, name: j.name, avatar: j.avatar, status: j.status, isMain: j.isMain, role: j.role, tier: j.tier })),
    preview: chat.preview || "",
    updatedAt: chat.updatedAt,
    lastFrom: lastMsg?.fromType || "system",
    pendingApprovals: pending,
    unread: state.messages.filter((m) => m.chatId === chat.id && m.createdAt > (chat.lastReadAt || 0) && m.fromType !== "user").length,
  };
}

app.get("/api/chats", (req, res) => {
  const user = requireUser(req);
  const q = String(req.query.q || "").toLowerCase();
  let chats = state.chats.filter((c) => c.userId === user.id);
  if (q) chats = chats.filter((c) => c.title.toLowerCase().includes(q) || (c.preview || "").toLowerCase().includes(q));
  chats.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
  res.json({ chats: chats.map((c) => chatView(user.id, c)) });
});

app.post("/api/chats", (req, res) => {
  const user = requireUser(req);
  const kind = req.body?.kind === "group" ? "group" : "dm";
  const ids = Array.isArray(req.body?.joltIds) ? (req.body.joltIds as unknown[]).map(String) : [];
  const owned = ids.map((id) => joltById(user.id, id)).filter(Boolean) as Jolt[];
  if (!owned.length) throw new HttpError(400, "Pick at least one jolt.");
  if (kind === "dm" && owned.length !== 1) throw new HttpError(400, "A 1:1 chat has exactly one jolt.");
  if (kind === "dm") {
    const existing = state.chats.find((c) => c.userId === user.id && c.kind === "dm" && c.joltIds[0] === owned[0]!.id);
    if (existing) {
      res.json({ chat: chatView(user.id, existing) });
      return;
    }
  }
  const chat: Chat = {
    id: newId("cht"),
    userId: user.id,
    kind,
    title: kind === "dm" ? owned[0]!.name : `Group · ${owned.map((j) => j.name.split(" ")[0]).join(", ")}`,
    joltIds: owned.map((j) => j.id),
    pinned: false,
    createdAt: now(),
    updatedAt: now(),
    preview: "",
  };
  state.chats.push(chat);
  if (kind === "group") {
    state.messages.push({
      id: newId("msg"),
      chatId: chat.id,
      userId: user.id,
      fromType: "system",
      content: `Group chat created with ${owned.map((j) => j.name).join(", ")}.`,
      kind: "system",
      createdAt: now(),
    });
  }
  persist();
  res.json({ chat: chatView(user.id, chat) });
});

app.patch("/api/chats/:id", (req, res) => {
  const user = requireUser(req);
  const chat = state.chats.find((c) => c.id === req.params.id && c.userId === user.id);
  if (!chat) throw new HttpError(404, "Chat not found.");
  if (typeof req.body?.pinned === "boolean") chat.pinned = req.body.pinned;
  if (typeof req.body?.title === "string" && req.body.title.trim() && chat.kind === "group") chat.title = req.body.title.slice(0, 80);
  if (Array.isArray(req.body?.joltIds) && chat.kind === "group") {
    const owned = (req.body.joltIds as unknown[]).map(String).map((id) => joltById(user.id, id)).filter(Boolean) as Jolt[];
    if (!owned.length) throw new HttpError(400, "A group chat needs at least one jolt.");
    chat.joltIds = owned.map((j) => j.id);
  }
  persist();
  res.json({ chat: chatView(user.id, chat) });
});

app.delete("/api/chats/:id", (req, res) => {
  const user = requireUser(req);
  const chat = state.chats.find((c) => c.id === req.params.id && c.userId === user.id);
  if (!chat) throw new HttpError(404, "Chat not found.");
  state.chats = state.chats.filter((c) => c.id !== chat.id);
  state.messages = state.messages.filter((m) => m.chatId !== chat.id);
  persist();
  res.json({ ok: true });
});

function messageView(m: (typeof state.messages)[number], userId: string) {
  const jolt = m.fromJoltId ? joltById(userId, m.fromJoltId) : undefined;
  const to = m.toJoltId ? joltById(userId, m.toJoltId) : undefined;
  let fileInfo: { id: string; name: string; mime: string } | undefined;
  if (m.meta?.fileId) {
    const f = state.files[String(m.meta.fileId)];
    if (f) fileInfo = { id: f.rec.id, name: f.rec.name, mime: f.rec.mime };
  }
  return {
    id: m.id,
    chatId: m.chatId,
    fromType: m.fromType,
    fromJoltId: m.fromJoltId,
    fromName: jolt?.name,
    fromAvatar: jolt?.avatar,
    toName: to?.name,
    content: m.content,
    kind: m.kind,
    meta: m.meta,
    file: fileInfo,
    createdAt: m.createdAt,
  };
}

app.get("/api/chats/:id/messages", (req, res) => {
  const user = requireUser(req);
  const chat = state.chats.find((c) => c.id === req.params.id && c.userId === user.id);
  if (!chat) throw new HttpError(404, "Chat not found.");
  const since = asInt(req.query.since, 0);
  const limit = Math.min(asInt(req.query.limit, 200), 500);
  let msgs = state.messages.filter((m) => m.chatId === chat.id);
  if (since) msgs = msgs.filter((m) => m.createdAt > since);
  msgs = msgs.slice(-limit);
  const tasks = state.tasks.filter((t) => t.chatId === chat.id).slice(0, 40);
  chat.lastReadAt = now();
  persist();
  res.json({ chat: chatView(user.id, chat), messages: msgs.map((m) => messageView(m, user.id)), tasks: tasks.map(taskView) });
});

app.post("/api/chats/:id/messages", middlewareRateLimit(90, 60_000, "send"), (req, res) => {
  const user = requireUser(req);
  const chat = state.chats.find((c) => c.id === req.params.id && c.userId === user.id);
  if (!chat) throw new HttpError(404, "Chat not found.");
  const text = asString(req.body?.content, 12000).trim();
  if (!text) throw new HttpError(400, "Write a message first.");
  const effort: Effort = (["low", "medium", "high", "max"].includes(String(req.body?.effort)) ? String(req.body.effort) : user.settings.defaultEffort) as Effort;
  const targetJoltId: string | undefined = req.body?.joltId ? String(req.body.joltId) : undefined;
  const target = targetJoltId ? joltById(user.id, targetJoltId) : (chat.kind === "dm" ? joltById(user.id, chat.joltIds[0]!) : undefined);
  const jolt = target || joltById(user.id, chat.joltIds[0]!);
  if (!jolt) throw new HttpError(400, "This chat has no jolt to answer.");

  const messageId = newId("msg");
  state.messages.push({
    id: messageId,
    chatId: chat.id,
    userId: user.id,
    fromType: "user",
    fromJoltId: undefined,
    toJoltId: jolt.id,
    content: text,
    kind: "text",
    meta: { effort },
    createdAt: now(),
  });
  chat.updatedAt = now();
  chat.lastReadAt = now();
  chat.preview = text.slice(0, 140);

  let task: Task | null = null;
  let error: string | null = null;
  try {
    task = createTask({
      user,
      jolt,
      title: text.split("\n")[0]!.slice(0, 80) || "New request",
      prompt: text,
      chatId: chat.id,
      effort,
    });
    awardOnce(user.id, "first_task");
    scheduleTaskRun(task.id);
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
    state.messages.push({
      id: newId("msg"),
      chatId: chat.id,
      userId: user.id,
      fromType: "system",
      content: error,
      kind: "system",
      createdAt: now(),
    });
  }
  persist();
  res.json({ message: messageView(state.messages.find((m) => m.id === messageId)!, user.id), task: task ? taskView(task) : null, error });
});

// ---------------------------------------------------------------------------
// Group chat: ask several jolts at once
// ---------------------------------------------------------------------------
app.post("/api/chats/:id/broadcast", (req, res) => {
  const user = requireUser(req);
  const chat = state.chats.find((c) => c.id === req.params.id && c.userId === user.id);
  if (!chat || chat.kind !== "group") throw new HttpError(400, "Broadcast works in group chats.");
  const text = asString(req.body?.content, 8000).trim();
  if (!text) throw new HttpError(400, "Write a message first.");
  const ids: string[] = Array.isArray(req.body?.joltIds) && req.body.joltIds.length ? (req.body.joltIds as unknown[]).map(String) : chat.joltIds;
  const effort: Effort = (["low", "medium", "high", "max"].includes(String(req.body?.effort)) ? String(req.body.effort) : "medium") as Effort;
  state.messages.push({
    id: newId("msg"),
    chatId: chat.id,
    userId: user.id,
    fromType: "user",
    content: text,
    kind: "text",
    meta: { effort, broadcast: ids.length },
    createdAt: now(),
  });
  const created: string[] = [];
  const failures: string[] = [];
  for (const id of ids.slice(0, 4)) {
    const jolt = joltById(user.id, id);
    if (!jolt) continue;
    try {
      const t = createTask({ user, jolt, title: text.split("\n")[0]!.slice(0, 70), prompt: text, chatId: chat.id, effort });
      scheduleTaskRun(t.id);
      created.push(t.id);
    } catch (err) {
      failures.push(`${jolt.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  chat.updatedAt = now();
  persist();
  res.json({ taskIds: created, failures });
});

// ===========================================================================
// TASKS
// ===========================================================================
function taskView(t: Task) {
  return {
    id: t.id,
    joltId: t.joltId,
    chatId: t.chatId,
    title: t.title,
    status: t.status,
    effort: t.effort,
    tier: t.tier,
    progress: t.progress,
    activity: t.activity.slice(-40),
    result: t.result,
    error: t.error,
    modelUsed: t.modelUsed,
    fallbacks: t.fallbacks,
    createdAt: t.createdAt,
    startedAt: t.startedAt,
    endedAt: t.endedAt,
    parentTaskId: t.parentTaskId,
    depth: t.depth,
    approvalId: t.approvalId,
    routineId: t.routineId,
    toolCalls: t.toolCalls.slice(-12),
  };
}

app.get("/api/tasks", (req, res) => {
  const user = requireUser(req);
  const joltId = req.query.joltId ? String(req.query.joltId) : "";
  const status = req.query.status ? String(req.query.status) : "";
  let tasks = state.tasks.filter((t) => t.userId === user.id);
  if (joltId) tasks = tasks.filter((t) => t.joltId === joltId);
  if (status) tasks = tasks.filter((t) => t.status === status);
  res.json({ tasks: tasks.slice(0, 100).map(taskView) });
});

app.get("/api/tasks/:id", (req, res) => {
  const user = requireUser(req);
  const task = state.tasks.find((t) => t.id === req.params.id && t.userId === user.id);
  if (!task) throw new HttpError(404, "Task not found.");
  const approvals = state.approvals.filter((a) => a.taskId === task.id);
  res.json({ task: taskView(task), approvals: approvals.map(approvalView), children: state.tasks.filter((t) => t.parentTaskId === task.id).map(taskView) });
});

app.post("/api/tasks/:id/pause", (req, res) => {
  const user = requireUser(req);
  pauseTask(user.id, req.params.id);
  const t = state.tasks.find((x) => x.id === req.params.id);
  res.json({ task: t ? taskView(t) : null });
});

app.post("/api/tasks/:id/resume", (req, res) => {
  const user = requireUser(req);
  resumeTask(user.id, req.params.id);
  const t = state.tasks.find((x) => x.id === req.params.id);
  res.json({ task: t ? taskView(t) : null });
});

app.post("/api/tasks/:id/cancel", (req, res) => {
  const user = requireUser(req);
  cancelTask(user.id, req.params.id);
  res.json({ ok: true });
});

app.post("/api/tasks/:id/fix", async (req, res) => {
  const user = requireUser(req);
  const task = state.tasks.find((t) => t.id === req.params.id && t.userId === user.id);
  if (!task) throw new HttpError(404, "Task not found.");
  const jolt = joltById(user.id, task.joltId);
  if (!jolt) throw new HttpError(404, "Jolt not found.");
  const errorText = asString(req.body?.error || task.error || "the last error", 2000);
  const newTask = createTask({
    user,
    jolt,
    title: `Fix: ${task.title}`.slice(0, 90),
    prompt: `The last run failed with this error:\n${errorText}\n\nExplain it in plain language, then fix the code in the project and re-run it.`,
    chatId: task.chatId,
    effort: "high" as Effort,
    skipLimits: true,
  });
  scheduleTaskRun(newTask.id);
  res.json({ task: taskView(newTask) });
});

// ===========================================================================
// APPROVALS
// ===========================================================================
function approvalView(a: Approval) {
  const jolt = joltById(a.userId, a.joltId);
  return {
    id: a.id,
    joltId: a.joltId,
    joltName: jolt?.name,
    joltAvatar: jolt?.avatar,
    taskId: a.taskId,
    kind: a.kind,
    title: a.title,
    detail: a.detail,
    scopeNote: a.scopeNote,
    status: a.status,
    createdAt: a.createdAt,
    expiresAt: a.expiresAt,
    decidedAt: a.decidedAt,
    result: a.result,
  };
}

app.get("/api/approvals", (req, res) => {
  const user = requireUser(req);
  const includeAll = req.query.all === "1";
  const list = includeAll ? state.approvals.filter((a) => a.userId === user.id) : pendingApprovals(user.id);
  res.json({ approvals: list.slice(0, 100).map(approvalView) });
});

app.post("/api/approvals/:id/decide", (req, res) => {
  const user = requireUser(req);
  const decision = String(req.body?.decision || "");
  if (!["once", "always", "deny"].includes(decision)) throw new HttpError(400, "decision must be once, always or deny.");
  const approval = resolveApprovalDecision(user.id, req.params.id, decision as "once" | "always" | "deny");
  res.json({ approval: approvalView(approval) });
});

app.get("/api/audit", (req, res) => {
  const user = requireUser(req);
  const limit = Math.min(asInt(req.query.limit, 100), 300);
  res.json({ entries: state.audit.filter((a) => a.userId === user.id).slice(0, limit) });
});

// ===========================================================================
// ROUTINES
// ===========================================================================
function routineView(r: (typeof state.routines)[number]) {
  const jolt = joltById(r.userId, r.joltId);
  return { ...r, joltName: jolt?.name, joltAvatar: jolt?.avatar };
}

app.get("/api/routines", (req, res) => {
  const user = requireUser(req);
  res.json({ routines: listRoutines(user.id).map(routineView), limits: tierLimits(getEffectiveTier(user)) });
});

app.post("/api/routines", (req, res) => {
  const user = requireUser(req);
  const jolt = joltById(user.id, String(req.body?.joltId || ""));
  if (!jolt) throw new HttpError(404, "Jolt not found.");
  const routine = createRoutine({
    user,
    jolt,
    name: String(req.body?.name || "New routine"),
    schedule: String(req.body?.schedule || "daily_08:00"),
    trigger: String(req.body?.trigger || "manual"),
    prompt: String(req.body?.prompt || ""),
  });
  awardOnce(user.id, "first_routine");
  res.json({ routine: routineView(routine), user: publicUser(user) });
});

app.patch("/api/routines/:id", (req, res) => {
  const user = requireUser(req);
  const routine = updateRoutine(user.id, req.params.id, req.body || {});
  res.json({ routine: routineView(routine) });
});

app.delete("/api/routines/:id", (req, res) => {
  const user = requireUser(req);
  deleteRoutine(user.id, req.params.id);
  res.json({ ok: true });
});

app.post("/api/routines/:id/run", (req, res) => {
  const user = requireUser(req);
  const result = fireRoutine(user.id, req.params.id, "manual");
  if ("error" in result && result.error) throw new HttpError(429, result.error);
  res.json({ task: taskView(result as Task) });
});

app.post("/api/routines/trigger/:trigger", (req, res) => {
  const user = requireUser(req);
  const { fired, skipped } = fireTriggers(user.id, req.params.trigger);
  res.json({ fired, skipped });
});

// ===========================================================================
// CONNECTORS
// ===========================================================================
function publicConnectorInstall(c: (typeof state.connectors)[number]) {
  const jolt = joltById(c.userId, c.joltId);
  const def = CONNECTORS.find((d) => d.id === c.connectorId);
  return {
    id: c.id,
    joltId: c.joltId,
    joltName: jolt?.name,
    connectorId: c.connectorId,
    name: def?.name || c.connectorId,
    category: def?.category || "Other",
    summary: def?.summary || "",
    status: c.status,
    scopes: c.scopes.length ? c.scopes : def?.scopes || [],
    accountLabel: c.accountLabel,
    createdAt: c.createdAt,
    lastUsedAt: c.lastUsedAt,
    auth: def?.auth || "token",
    authHint: def?.authHint,
    actions: def?.actions || [],
  };
}

app.get("/api/connectors", (req, res) => {
  const user = requireUser(req);
  res.json({
    catalogue: CONNECTORS,
    installs: state.connectors.filter((c) => c.userId === user.id).map(publicConnectorInstall),
    mcp: state.mcp.filter((m) => m.userId === user.id),
    oauthReady: Boolean(process.env.GOOGLE_OAUTH_CLIENT_ID && process.env.GOOGLE_OAUTH_CLIENT_SECRET),
  });
});

app.post("/api/connectors/install", (req, res) => {
  const user = requireUser(req);
  const connectorId = String(req.body?.connectorId || "");
  const joltId = String(req.body?.joltId || "");
  const def = CONNECTORS.find((c) => c.id === connectorId);
  if (!def) throw new HttpError(404, "Unknown connector.");
  const jolt = joltById(user.id, joltId);
  if (!jolt) throw new HttpError(404, "Jolt not found.");
  const limits = tierLimits(getEffectiveTier(user));
  const installed = new Set(state.connectors.filter((c) => c.userId === user.id && c.status !== "revoked").map((c) => c.connectorId));
  if (!installed.has(connectorId) && installed.size >= limits.connectors) {
    throw new HttpError(403, `Your ${limits.label} plan allows ${limits.connectors} connectors across your team. Unlock S2 for ${TIERS.s2.connectors}.`, "CONNECTOR_LIMIT");
  }
  const existing = state.connectors.find((c) => c.userId === user.id && c.joltId === jolt.id && c.connectorId === connectorId);
  if (existing) {
    res.json({ install: publicConnectorInstall(existing), note: "Already installed for this jolt." });
    return;
  }
  const rec = {
    id: newId("cnx"),
    userId: user.id,
    joltId: jolt.id,
    connectorId,
    accountLabel: def.name,
    status: (def.auth === "browser" ? "connected" : "needs_auth") as "connected" | "needs_auth",
    scopes: def.scopes,
    credentialEnc: null,
    createdAt: now(),
  };
  state.connectors.push(rec);
  if (!jolt.connectors.includes(connectorId)) jolt.connectors.push(connectorId);
  awardOnce(user.id, "first_connector");
  addAudit(user.id, "connector.installed", `Installed ${def.name} for ${jolt.name}`, { connectorId, joltId: jolt.id });
  persist();
  res.json({ install: publicConnectorInstall(rec) });
});

app.post("/api/connectors/:id/token", (req, res) => {
  const user = requireUser(req);
  const rec = state.connectors.find((c) => c.id === req.params.id && c.userId === user.id);
  if (!rec) throw new HttpError(404, "Connector install not found.");
  const token = String(req.body?.token || "").trim();
  if (token.length < 8) throw new HttpError(400, "That token looks too short.");
  rec.credentialEnc = encryptSecret(token, `connector:${rec.id}`);
  rec.status = "connected";
  rec.lastUsedAt = now();
  const def = CONNECTORS.find((d) => d.id === rec.connectorId);
  rec.accountLabel = String(req.body?.label || def?.name || rec.connectorId).slice(0, 60);
  addAudit(user.id, "connector.connected", `Connected ${def?.name || rec.connectorId} (${rec.accountLabel})`, { connectorId: rec.connectorId });
  persist();
  res.json({ install: publicConnectorInstall(rec) });
});

app.post("/api/connectors/:id/revoke", (req, res) => {
  const user = requireUser(req);
  const rec = state.connectors.find((c) => c.id === req.params.id && c.userId === user.id);
  if (!rec) throw new HttpError(404, "Connector install not found.");
  rec.status = "revoked";
  rec.credentialEnc = null;
  const jolt = joltById(user.id, rec.joltId);
  if (jolt) jolt.connectors = jolt.connectors.filter((c) => c !== rec.connectorId);
  addAudit(user.id, "connector.revoked", `Revoked ${rec.connectorId}`, { connectorId: rec.connectorId });
  persist();
  res.json({ ok: true });
});

app.delete("/api/connectors/:id", (req, res) => {
  const user = requireUser(req);
  state.connectors = state.connectors.filter((c) => !(c.id === req.params.id && c.userId === user.id));
  persist();
  res.json({ ok: true });
});

// Google OAuth (consent) — needs GOOGLE_OAUTH_CLIENT_ID/SECRET configured server-side.
app.get("/api/connectors/oauth/google/start", (req, res) => {
  const user = requireUser(req);
  const connectorId = String(req.query.connectorId || "");
  const joltId = String(req.query.joltId || "");
  const def = CONNECTORS.find((c) => c.id === connectorId);
  const jolt = joltById(user.id, joltId);
  if (!def || !jolt) throw new HttpError(400, "Pick a connector and a jolt.");
  const clientId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  if (!clientId || !process.env.GOOGLE_OAUTH_CLIENT_SECRET) {
    throw new HttpError(501, "Google sign-in is not configured on this server. Add GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET, or install the connector and paste an access token instead.");
  }
  const stateKey = randomToken(16);
  state.oauthStates[stateKey] = { userId: user.id, joltId: jolt.id, connectorId, provider: "google", at: now() };
  persist();
  const redirectUri = `${PUBLIC_BASE || `${req.protocol}://${req.headers.host}`}/api/connectors/oauth/google/callback`;
  const scope =
    connectorId === "gmail"
      ? "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send"
      : connectorId === "google_calendar"
        ? "https://www.googleapis.com/auth/calendar.events"
        : "https://www.googleapis.com/auth/drive.readonly";
  const url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    scope: `openid email ${scope}`,
    state: stateKey,
  }).toString()}`;
  res.json({ url });
});

app.get("/api/connectors/oauth/google/callback", async (req, res) => {
  const code = String(req.query.code || "");
  const stateKey = String(req.query.state || "");
  const pendingState = state.oauthStates[stateKey];
  if (!code || !pendingState) {
    res.status(400).send("OAuth state is invalid or expired. Close this tab and start again from jolts.");
    return;
  }
  delete state.oauthStates[stateKey];
  try {
    const redirectUri = `${PUBLIC_BASE || `${req.protocol}://${req.headers.host}`}/api/connectors/oauth/google/callback`;
    const { refresh } = await exchangeGoogleCode(code, redirectUri);
    const rec = state.connectors.find(
      (c) => c.userId === pendingState.userId && c.joltId === pendingState.joltId && c.connectorId === pendingState.connectorId && c.status !== "revoked",
    );
    if (!rec) throw new Error("Connector install disappeared.");
    rec.credentialEnc = encryptSecret(refresh, `connector:${rec.id}`);
    rec.status = "connected";
    rec.accountLabel = pendingState.connectorId;
    addAudit(pendingState.userId, "connector.oauth", `Google connected for ${pendingState.connectorId}`, { connectorId: pendingState.connectorId });
    persist();
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.send(`<!doctype html><meta charset="utf-8"><title>Connected</title><body style="font-family:-apple-system,sans-serif;background:#0b0d12;color:#eef1f7;padding:32px"><h1 style="font-size:22px">Connected ✓</h1><p>You can close this tab and return to jolts.</p><script>setTimeout(()=>{window.close()},1200)</script>`);
  } catch (err) {
    res.status(400).send(`<body style="font-family:-apple-system,sans-serif;padding:32px"><h1>Could not connect</h1><pre>${String(err instanceof Error ? err.message : err).replace(/[<>&]/g, "")}</pre></body>`);
  }
});

// MCP servers
app.post("/api/mcp", async (req, res) => {
  const user = requireUser(req);
  const url = String(req.body?.url || "").trim();
  if (!/^https:\/\//.test(url)) throw new HttpError(400, "MCP servers must be https URLs (remote MCP only).");
  const name = String(req.body?.name || "MCP server").slice(0, 60);
  const authToken = String(req.body?.token || "").trim();
  let tools: { name: string; description: string }[] = [];
  let lastError: string | null = null;
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(authToken ? { authorization: `Bearer ${authToken}` } : {}) },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      signal: AbortSignal.timeout(15000),
    });
    const text = await r.text();
    const jsonLine = text.split("\n").find((l) => l.trim().startsWith("{")) || text;
    const parsed = JSON.parse(jsonLine) as { result?: { tools?: { name: string; description?: string }[] } };
    tools = (parsed.result?.tools || []).map((t) => ({ name: t.name, description: t.description || "" })).slice(0, 60);
    if (!r.ok) lastError = `HTTP ${r.status}`;
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
  }
  const rec = {
    id: newId("mcp"),
    userId: user.id,
    name,
    url,
    connectorId: "mcp",
    enabled: true,
    tools,
    createdAt: now(),
    lastError,
  };
  state.mcp.push(rec);
  if (authToken) {
    // MCP auth is stored per server in the connector token table keyed by install.
    state.connectors.push({ id: rec.id, userId: user.id, joltId: "", connectorId: `mcp:${rec.id}`, accountLabel: name, status: "connected", scopes: ["mcp"], credentialEnc: encryptSecret(authToken, `connector:${rec.id}`), createdAt: now() });
  }
  addAudit(user.id, "mcp.added", `Added MCP server ${name}`, { mcpId: rec.id });
  persist();
  res.json({ server: rec });
});

app.delete("/api/mcp/:id", (req, res) => {
  const user = requireUser(req);
  state.mcp = state.mcp.filter((m) => !(m.id === req.params.id && m.userId === user.id));
  state.connectors = state.connectors.filter((c) => c.id !== req.params.id);
  persist();
  res.json({ ok: true });
});

// ===========================================================================
// SKILLS
// ===========================================================================
function publicSkill(s: (typeof state.skills)[number]) {
  return {
    id: s.id,
    name: s.name,
    category: s.category,
    summary: s.summary,
    instructions: s.instructions,
    permissions: s.permissions,
    safety: s.safety,
    builtin: s.builtin,
    authorName: s.authorName,
    installs: s.installs,
    createdAt: s.createdAt,
  };
}

app.get("/api/skills", (req, res) => {
  const user = requireUser(req);
  const q = String(req.query.q || "").toLowerCase();
  const category = String(req.query.category || "");
  let skills = state.skills.filter((s) => s.builtin || s.userId === null || s.userId === user.id);
  if (q) skills = skills.filter((s) => s.name.toLowerCase().includes(q) || s.summary.toLowerCase().includes(q) || s.category.toLowerCase().includes(q));
  if (category) skills = skills.filter((s) => s.category === category);
  const installed = state.joltSkills.filter((js) => js.userId === user.id);
  res.json({
    skills: skills.map((s) => ({ ...publicSkill(s), installedFor: installed.filter((i) => i.skillId === s.id).map((i) => ({ joltId: i.joltId, enabled: i.enabled })) })),
    categories: [...new Set(state.skills.map((s) => s.category))].sort(),
  });
});

app.post("/api/skills", (req, res) => {
  const user = requireUser(req);
  const name = asString(req.body?.name, 60).trim();
  if (!name) throw new HttpError(400, "Give the skill a name.");
  const skill = {
    id: newId("skl"),
    userId: user.id,
    name,
    category: asString(req.body?.category, 40) || "Custom",
    summary: asString(req.body?.summary, 300) || `Created by ${user.name}`,
    instructions: asString(req.body?.instructions, 6000),
    permissions: Array.isArray(req.body?.permissions) ? (req.body.permissions as unknown[]).map(String).slice(0, 8) : ["files:read"],
    safety: asString(req.body?.safety, 500) || "Follow the user's approval rules for anything sensitive.",
    builtin: false,
    authorName: user.name,
    installs: 0,
    createdAt: now(),
  };
  state.skills.push(skill);
  addAudit(user.id, "skill.created", `Created skill "${name}"`, { skillId: skill.id });
  persist();
  res.json({ skill: publicSkill(skill) });
});

app.post("/api/skills/:id/install", (req, res) => {
  const user = requireUser(req);
  const skillId = req.params.id;
  const skill = state.skills.find((s) => s.id === skillId);
  if (!skill) throw new HttpError(404, "Skill not found.");
  const target = String(req.body?.target || "self");
  const joltId = String(req.body?.joltId || "");
  const jolt = joltById(user.id, joltId);
  if (!jolt) throw new HttpError(404, "Jolt not found.");
  const result = applySkillInstall(user, jolt, skillId, target);
  awardOnce(user.id, "install_skill");
  res.json({ ok: true, result });
});

function applySkillInstall(user: User, jolt: Jolt, skillId: string, target: string): string {
  const skill = state.skills.find((s) => s.id === skillId);
  if (!skill) throw new HttpError(404, "Skill not found.");
  const targets = target === "everybody" ? joltsOf(user.id) : target && target !== "self" ? joltsOf(user.id).filter((j) => j.id === target) : [jolt];
  for (const t of targets) {
    if (!state.joltSkills.some((js) => js.joltId === t.id && js.skillId === skillId)) {
      state.joltSkills.push({ joltId: t.id, userId: user.id, skillId, enabled: true, installedAt: now() });
    }
    if (!t.skills.includes(skillId)) t.skills.push(skillId);
  }
  skill.installs++;
  addAudit(user.id, "skill.installed", `Installed "${skill.name}" for ${targets.map((t) => t.name).join(", ")}`, { skillId, target });
  persist();
  return `Installed "${skill.name}" for ${targets.map((t) => t.name).join(", ")}.`;
}

app.post("/api/jolts/:id/skills/:skillId", (req, res) => {
  const { user, jolt } = ownedJolt(req);
  const enabled = Boolean(req.body?.enabled);
  const rec = state.joltSkills.find((js) => js.joltId === jolt.id && js.skillId === req.params.skillId);
  if (rec) rec.enabled = enabled;
  else state.joltSkills.push({ joltId: jolt.id, userId: user.id, skillId: req.params.skillId, enabled, installedAt: now() });
  persist();
  res.json({ ok: true });
});

app.delete("/api/jolts/:id/skills/:skillId", (req, res) => {
  const { jolt } = ownedJolt(req);
  state.joltSkills = state.joltSkills.filter((js) => !(js.joltId === jolt.id && js.skillId === req.params.skillId));
  jolt.skills = jolt.skills.filter((s) => s !== req.params.skillId);
  persist();
  res.json({ ok: true });
});

// Save a successful task as a new skill (Teach a task → draft skill).
app.post("/api/skills/from-task/:taskId", async (req, res) => {
  const user = requireUser(req);
  const task = state.tasks.find((t) => t.id === req.params.taskId && t.userId === user.id);
  if (!task) throw new HttpError(404, "Task not found.");
  if (task.status !== "done") throw new HttpError(400, "Only finished tasks can be saved as a skill.");
  const jolt = joltById(user.id, task.joltId);
  if (!jolt) throw new HttpError(404, "Jolt not found.");
  let instructions = "";
  const steps = task.toolCalls.map((tc, i) => `${i + 1}. ${tc.name}${tc.args && Object.keys(tc.args).length ? ` (${Object.keys(tc.args).join(", ")})` : ""}: ${tc.result || ""}`).join("\n");
  try {
    const routed = await quickComplete({
      tier: task.tier,
      effort: "low",
      system:
        "You convert a successful agent run into a reusable skill pack. Reply with ONLY JSON: {\"name\":string,\"category\":string,\"summary\":string,\"instructions\":string,\"permissions\":string[],\"safety\":string}. Instructions must be numbered steps a future agent can follow, referencing the tools it used. Safety must state what still needs user approval.",
      user: `Task: ${task.title}\nRequest: ${truncate(task.prompt, 3000)}\nTools used:\n${truncate(steps, 3000)}\nResult: ${truncate(task.result || "", 2000)}`,
      maxTokens: 900,
    });
    const parsed = extractJson<{ name: string; category: string; summary: string; instructions: string; permissions: string[]; safety: string }>(routed.text);
    if (parsed) {
      instructions = parsed.instructions;
      const skill = {
        id: newId("skl"),
        userId: user.id,
        name: (parsed.name || task.title).slice(0, 60),
        category: (parsed.category || "Custom").slice(0, 40),
        summary: (parsed.summary || "").slice(0, 300),
        instructions: instructions.slice(0, 6000),
        permissions: Array.isArray(parsed.permissions) ? parsed.permissions.slice(0, 8) : [],
        safety: (parsed.safety || "Sensitive actions need approval.").slice(0, 500),
        builtin: false,
        authorName: user.name,
        installs: 0,
        createdAt: now(),
      };
      state.skills.push(skill);
      addAudit(user.id, "skill.drafted", `Drafted skill "${skill.name}" from a task`, { skillId: skill.id, taskId: task.id });
      persist();
      res.json({ skill: publicSkill(skill), source: "model" });
      return;
    }
  } catch (err) {
    // Fall through to a deterministic draft — never fake a model result.
    console.warn("[skills] model draft failed:", err instanceof Error ? err.message : err);
  }
  const skill = {
    id: newId("skl"),
    userId: user.id,
    name: task.title.slice(0, 60),
    category: "Custom",
    summary: `Draft from "${task.title}"`,
    instructions: `1. Read the request.\n${steps || "2. Do the work."}\n${task.toolCalls.length + 2}. Summarize the outcome.`,
    permissions: [...new Set(task.toolCalls.map((t) => t.name))].slice(0, 8),
    safety: "Anything that sends, publishes, deletes or signs in still needs an approval card.",
    builtin: false,
    authorName: user.name,
    installs: 0,
    createdAt: now(),
  };
  state.skills.push(skill);
  persist();
  res.json({ skill: publicSkill(skill), source: "steps" });
});

// ===========================================================================
// MEMORY
// ===========================================================================
app.get("/api/memory", (req, res) => {
  const user = requireUser(req);
  const joltId = req.query.joltId ? String(req.query.joltId) : "";
  let mems = state.memories.filter((m) => m.userId === user.id);
  if (joltId === "global") mems = mems.filter((m) => m.joltId === null);
  else if (joltId) mems = mems.filter((m) => m.joltId === joltId);
  res.json({ memories: mems, limits: tierLimits(getEffectiveTier(user)) });
});

app.post("/api/memory", (req, res) => {
  const user = requireUser(req);
  const content = asString(req.body?.content, 1000).trim();
  if (!content) throw new HttpError(400, "Memory text is required.");
  const limits = tierLimits(getEffectiveTier(user));
  if (state.memories.filter((m) => m.userId === user.id).length >= limits.memoryItems) {
    throw new HttpError(403, `Your ${limits.label} plan stores ${limits.memoryItems} memories. Delete some or unlock S2 for ${TIERS.s2.memoryItems}.`);
  }
  const joltId = req.body?.joltId ? String(req.body.joltId) : null;
  if (joltId && !joltById(user.id, joltId)) throw new HttpError(404, "Jolt not found.");
  const mem = { id: newId("mem"), userId: user.id, joltId, content, kind: (String(req.body?.kind || "fact") as "fact" | "preference" | "learned"), createdAt: now() };
  state.memories.push(mem);
  persist();
  res.json({ memory: mem });
});

app.patch("/api/memory/:id", (req, res) => {
  const user = requireUser(req);
  const mem = state.memories.find((m) => m.id === req.params.id && m.userId === user.id);
  if (!mem) throw new HttpError(404, "Memory not found.");
  if (typeof req.body?.content === "string" && req.body.content.trim()) mem.content = req.body.content.slice(0, 1000);
  persist();
  res.json({ memory: mem });
});

app.delete("/api/memory/:id", (req, res) => {
  const user = requireUser(req);
  state.memories = state.memories.filter((m) => !(m.id === req.params.id && m.userId === user.id));
  persist();
  res.json({ ok: true });
});

app.delete("/api/memory", (req, res) => {
  const user = requireUser(req);
  const joltId = req.query.joltId ? String(req.query.joltId) : "";
  state.memories = state.memories.filter(
    (m) => !(m.userId === user.id && (joltId === "global" ? m.joltId === null : joltId ? m.joltId === joltId : true)),
  );
  persist();
  res.json({ ok: true });
});

// ===========================================================================
// FILES & LIBRARY
// ===========================================================================
const ALLOWED_UPLOAD_MIME = new Set([
  "image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml",
  "application/pdf", "text/plain", "text/markdown", "text/csv", "application/json",
  "audio/mpeg", "audio/wav", "audio/ogg", "video/mp4", "video/webm",
  "text/html", "text/css", "text/javascript", "application/javascript",
]);
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

function publicFile(f: (typeof state.files)[string]["rec"]) {
  const jolt = joltById(f.userId, f.joltId);
  return { ...f, joltName: jolt?.name, url: `/api/files/${f.id}/raw` };
}

app.get("/api/files", (req, res) => {
  const user = requireUser(req);
  const joltId = req.query.joltId ? String(req.query.joltId) : "";
  const kind = req.query.kind ? String(req.query.kind) : "";
  let files = Object.values(state.files).filter((f) => f.rec.userId === user.id).map((f) => f.rec);
  if (joltId) files = files.filter((f) => f.joltId === joltId);
  if (kind) files = files.filter((f) => f.kind === kind);
  files.sort((a, b) => b.updatedAt - a.updatedAt);
  res.json({ files: files.slice(0, 300).map(publicFile) });
});

app.post("/api/files", (req, res) => {
  const user = requireUser(req);
  const { joltId, name, mime, dataBase64, kind } = req.body || {};
  const jolt = joltById(user.id, String(joltId || ""));
  if (!jolt) throw new HttpError(404, "Jolt not found.");
  const cleanName = cleanPath(String(name || "upload.bin")).split("/").pop() || "upload.bin";
  const type = String(mime || mimeFor(cleanName));
  if (!ALLOWED_UPLOAD_MIME.has(type)) throw new HttpError(415, `File type ${type} is not supported.`);
  const b64 = String(dataBase64 || "");
  const bytes = Math.floor((b64.length * 3) / 4);
  if (!b64 || bytes > MAX_UPLOAD_BYTES) throw new HttpError(413, "Files can be up to 8 MB.");
  const rec = writeFileBlob(user.id, jolt.id, cleanName, b64, kind === "page" ? "page" : kind === "media" ? "media" : "upload", null, type);
  persist();
  res.json({ file: publicFile(rec) });
});

app.get("/api/files/:id", (req, res) => {
  const user = requireUser(req);
  const f = state.files[req.params.id];
  if (!f || f.rec.userId !== user.id) throw new HttpError(404, "File not found.");
  let text: string | undefined;
  if (f.rec.mime.startsWith("text/") || f.rec.mime.includes("json") || f.rec.kind === "page") text = readFileText(f.rec.id).slice(0, 200_000);
  res.json({ file: publicFile(f.rec), text });
});

app.patch("/api/files/:id", (req, res) => {
  const user = requireUser(req);
  const f = state.files[req.params.id];
  if (!f || f.rec.userId !== user.id) throw new HttpError(404, "File not found.");
  const content = req.body?.content;
  if (typeof content !== "string") throw new HttpError(400, "content is required.");
  updateFileContent(f.rec.id, Buffer.from(content, "utf8").toString("base64"), "user edit");
  res.json({ file: publicFile(f.rec) });
});

app.delete("/api/files/:id", (req, res) => {
  const user = requireUser(req);
  const f = state.files[req.params.id];
  if (!f || f.rec.userId !== user.id) throw new HttpError(404, "File not found.");
  delete state.files[req.params.id];
  delete state.fileBlobs[req.params.id];
  delete state.served[`/f/${req.params.id}`];
  persist();
  res.json({ ok: true });
});

app.get("/api/files/:id/raw", (req, res) => {
  const user = authUser(req);
  const f = state.files[req.params.id];
  if (!f) throw new HttpError(404, "File not found.");
  const isOwner = user?.id === f.rec.userId;
  if (!isOwner && !f.rec.published) throw new HttpError(403, "This file is private.");
  const buf = Buffer.from(state.fileBlobs[f.rec.id] || "", "base64");
  res.setHeader("Content-Type", f.rec.mime);
  res.setHeader("Content-Length", String(buf.length));
  res.setHeader("Cache-Control", "private, max-age=30");
  res.end(buf);
});

// Share a Library file (image/report) publicly — always via approval-style explicit user action.
app.post("/api/files/:id/share", (req, res) => {
  const user = requireUser(req);
  const f = state.files[req.params.id];
  if (!f || f.rec.userId !== user.id) throw new HttpError(404, "File not found.");
  if (!f.rec.published) {
    const approval = makeApproval({
      user,
      jolt: joltById(user.id, f.rec.joltId) || joltsOf(user.id)[0]!,
      task: null,
      kind: "publish",
      title: `Publish file "${f.rec.name}"`,
      detail: `Anyone with the link will be able to view ${f.rec.name}. You can make it private again at any time.`,
      payload: { tool: "file_publish", fileId: f.rec.id },
    });
    res.json({ approvalId: approval.id, needsApproval: true });
    return;
  }
  res.json({ path: `/s/${f.rec.sharedSlug}` });
});

app.post("/api/files/:id/unshare", (req, res) => {
  const user = requireUser(req);
  const f = state.files[req.params.id];
  if (!f || f.rec.userId !== user.id) throw new HttpError(404, "File not found.");
  f.rec.published = false;
  addAudit(user.id, "file.unshared", `Made "${f.rec.name}" private again`);
  persist();
  res.json({ ok: true });
});

// ===========================================================================
// PROJECTS (coding workspace with versions + live preview + sandbox run)
// ===========================================================================
function projectView(p: Project) {
  const jolt = joltById(p.userId, p.joltId);
  const files = listProjectFiles(p.id).map((f) => ({ path: f.path, size: f.content.length }));
  return { ...p, joltName: jolt?.name, joltAvatar: jolt?.avatar, files, previewPath: `/api/projects/${p.id}/preview/index.html`, sharedPreviewPath: p.shareSlug ? `/pv/${p.shareSlug}/` : null, publishedPath: p.published && p.publishSlug ? `/p/${p.publishSlug}/` : null };
}

app.get("/api/projects", (req, res) => {
  const user = requireUser(req);
  const joltId = req.query.joltId ? String(req.query.joltId) : "";
  let projects = state.projects.filter((p) => p.userId === user.id);
  if (joltId) projects = projects.filter((p) => p.joltId === joltId);
  projects.sort((a, b) => b.updatedAt - a.updatedAt);
  res.json({ projects: projects.map(projectView) });
});

app.post("/api/projects", (req, res) => {
  const user = requireUser(req);
  const jolt = joltById(user.id, String(req.body?.joltId || "")) || joltsOf(user.id)[0];
  if (!jolt) throw new HttpError(404, "Jolt not found.");
  const project: Project = {
    id: newId("prj"),
    userId: user.id,
    joltId: jolt.id,
    name: asString(req.body?.name, 60).trim() || "Untitled project",
    createdAt: now(),
    updatedAt: now(),
    published: false,
    entry: "index.html",
    version: 0,
    versions: [],
  };
  state.projects.push(project);
  writeProjectFile(project.id, "index.html", `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${project.name}</title>\n<style>\n  body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#0b0d12;color:#eef1f7}\n  h1{font-size:28px}\n</style>\n</head>\n<body>\n  <h1>${project.name}</h1>\n  <p>Edit index.html or ask your jolt to build here.</p>\n</body>\n</html>`, "created");
  project.entry = "index.html";
  awardOnce(user.id, "first_project");
  addAudit(user.id, "project.created", `Created project "${project.name}"`, { projectId: project.id });
  persist();
  res.json({ project: projectView(project) });
});

function ownedProject(req: Request): { user: User; project: Project } {
  const user = requireUser(req);
  const project = state.projects.find((p) => p.id === req.params.id && p.userId === user.id);
  if (!project) throw new HttpError(404, "Project not found.");
  return { user, project };
}

app.get("/api/projects/:id", (req, res) => {
  const { project } = ownedProject(req);
  res.json({ project: projectView(project), files: listProjectFiles(project.id), versions: project.versions.slice(-30) });
});

app.put("/api/projects/:id/file", (req, res) => {
  const { user, project } = ownedProject(req);
  const filePath = cleanPath(String(req.body?.path || ""));
  if (!filePath) throw new HttpError(400, "path is required.");
  const content = String(req.body?.content ?? "");
  const prev = listProjectFiles(project.id).find((f) => f.path === filePath)?.content;
  writeProjectFile(project.id, filePath, content, req.body?.note || "user edit");
  // Create a reviewable diff for the user (accept is implicit since this is the user's own edit).
  if (prev !== undefined && prev !== content) {
    addAudit(user.id, "project.file_edited", `Edited ${filePath} in "${project.name}"`, { projectId: project.id, path: filePath });
  }
  res.json({ project: projectView(project), files: listProjectFiles(project.id) });
});

app.post("/api/projects/:id/file", (req, res) => {
  const { project } = ownedProject(req);
  const filePath = cleanPath(String(req.body?.path || ""));
  if (!filePath) throw new HttpError(400, "path is required.");
  if (listProjectFiles(project.id).some((f) => f.path === filePath)) throw new HttpError(409, "That file already exists.");
  writeProjectFile(project.id, filePath, String(req.body?.content ?? ""), "created");
  res.json({ project: projectView(project), files: listProjectFiles(project.id) });
});

app.delete("/api/projects/:id/file", (req, res) => {
  const { project } = ownedProject(req);
  const filePath = cleanPath(String(req.query.path || ""));
  if (!filePath) throw new HttpError(400, "path is required.");
  delete state.projectFiles[`${project.id}:${filePath}`];
  project.updatedAt = now();
  project.version++;
  persist();
  res.json({ ok: true, files: listProjectFiles(project.id) });
});

app.post("/api/projects/:id/search-replace", (req, res) => {
  const { project } = ownedProject(req);
  const find = String(req.body?.find ?? "");
  const replace = String(req.body?.replace ?? "");
  const pathOnly = req.body?.path ? cleanPath(String(req.body.path)) : null;
  if (!find) throw new HttpError(400, "find is required.");
  let changed = 0;
  for (const f of listProjectFiles(project.id)) {
    if (pathOnly && f.path !== pathOnly) continue;
    if (!f.content.includes(find)) continue;
    const next = f.content.split(find).join(replace);
    writeProjectFile(project.id, f.path, next, `replace "${find}"`);
    changed++;
  }
  res.json({ changed, files: listProjectFiles(project.id) });
});

app.post("/api/projects/:id/run", async (req, res) => {
  const { user, project } = ownedProject(req);
  if (!featureFlag("sandbox")) throw new HttpError(403, "Sandbox execution is disabled by the operator right now.");
  const limits = tierLimits(getEffectiveTier(user));
  const result = await runSandbox(user, project.id, limits.sandboxSeconds);
  addAudit(user.id, "sandbox.run", `Ran "${project.name}" (${result.ok ? "ok" : "error"})`, { projectId: project.id });
  res.json(result);
});

app.get("/api/projects/:id/versions", (req, res) => {
  const { project } = ownedProject(req);
  res.json({ versions: project.versions.slice(-50) });
});

// Undo to an earlier version: restores the file from the version snapshot.
app.post("/api/projects/:id/restore", (req, res) => {
  const { project } = ownedProject(req);
  const version = Number(req.body?.version);
  const snap = (state.versions[project.id] || []).find((v) => v.version === version);
  if (!snap) throw new HttpError(404, "That version is no longer available in history.");
  writeProjectFile(project.id, snap.path, snap.content, `restored from v${version}`);
  res.json({ project: projectView(project), files: listProjectFiles(project.id) });
});

app.post("/api/projects/:id/share", (req, res) => {
  const { user, project } = ownedProject(req);
  if (!project.shareSlug) project.shareSlug = newId("pv").slice(-10).toLowerCase();
  persist();
  res.json({ path: `/pv/${project.shareSlug}/`, slug: project.shareSlug });
});

app.post("/api/projects/:id/publish", (req, res) => {
  const { user, project } = ownedProject(req);
  if (project.published) {
    res.json({ published: true, path: `/p/${project.publishSlug}/`, already: true });
    return;
  }
  const approval = makeApproval({
    user,
    jolt: joltById(user.id, project.joltId) || joltsOf(user.id)[0]!,
    task: null,
    kind: "publish",
    title: `Publish "${project.name}"`,
    detail: `This makes the project a public web link that anyone can open. You can unpublish at any time.`,
    payload: { tool: "project_publish", projectId: project.id },
  });
  // Approval with no task: decide endpoint performs the publish via payload.
  res.json({ approvalId: approval.id, needsApproval: true });
});

app.post("/api/projects/:id/unpublish", (req, res) => {
  const { user, project } = ownedProject(req);
  project.published = false;
  delete state.published[project.publishSlug || ""];
  addAudit(user.id, "project.unpublished", `Unpublished "${project.name}"`, { projectId: project.id });
  persist();
  res.json({ ok: true });
});

app.delete("/api/projects/:id", (req, res) => {
  const { user, project } = ownedProject(req);
  state.projects = state.projects.filter((p) => p.id !== project.id);
  for (const key of Object.keys(state.projectFiles)) if (key.startsWith(`${project.id}:`)) delete state.projectFiles[key];
  delete state.versions[project.id];
  if (project.publishSlug) delete state.published[project.publishSlug];
  persist();
  res.json({ ok: true });
});

// Export project as zip
app.get("/api/projects/:id/export", async (req, res) => {
  const { project } = ownedProject(req);
  const zipSync = (await import("fflate")).zipSync;
  const files: Record<string, Uint8Array> = {};
  for (const f of listProjectFiles(project.id)) files[f.path] = new TextEncoder().encode(f.content);
  const zipped = zipSync(files, { level: 6 });
  addAudit(project.userId, "project.exported", `Exported "${project.name}"`, { projectId: project.id });
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", `attachment; filename="${project.name.replace(/[^\w\-]+/g, "_") || "project"}.zip"`);
  res.end(Buffer.from(zipped));
});

// GitHub commit/push/PR (optional). Requires a connected GitHub token on a jolt.
app.post("/api/projects/:id/github/push", async (req, res) => {
  const { user, project } = ownedProject(req);
  const jolt = joltById(user.id, project.joltId) || joltsOf(user.id)[0]!;
  const install = state.connectors.find((c) => c.userId === user.id && c.joltId === jolt.id && c.connectorId === "github" && c.status === "connected" && c.credentialEnc);
  if (!install) throw new HttpError(400, "Connect GitHub for this jolt first (Connectors → GitHub → paste a fine-grained token with repo contents write).");
  const repo = String(req.body?.repo || "").trim();
  const branch = String(req.body?.branch || "main").trim();
  const message = String(req.body?.message || "Update from jolts").slice(0, 200);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new HttpError(400, "repo must be owner/name.");
  const token = decryptSecret(install.credentialEnc!, `connector:${install.id}`);
  const headers = { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "jolts" };
  const refRes = await fetch(`https://api.github.com/repos/${repo}/git/ref/heads/${branch}`, { headers });
  const refJson = (await refRes.json().catch(() => ({}))) as { object?: { sha?: string }; message?: string };
  if (!refRes.ok || !refJson.object?.sha) throw new HttpError(400, `Could not read ${repo}@${branch}: ${refJson.message || refRes.status}`);
  const headSha = refJson.object.sha;
  const commitRes = await fetch(`https://api.github.com/repos/${repo}/git/commits/${headSha}`, { headers });
  const commitJson = (await commitRes.json()) as { tree?: { sha?: string } };
  const baseTree = commitJson.tree?.sha;
  const tree = listProjectFiles(project.id).map((f) => ({
    path: f.path,
    mode: "100644",
    type: "blob",
    content: f.content,
  }));
  const treeRes = await fetch(`https://api.github.com/repos/${repo}/git/trees`, { method: "POST", headers, body: JSON.stringify({ base_tree: baseTree, tree }) });
  const treeJson = (await treeRes.json()) as { sha?: string; message?: string };
  if (!treeRes.ok || !treeJson.sha) throw new HttpError(502, `GitHub tree failed: ${treeJson.message || treeRes.status}`);
  const newCommitRes = await fetch(`https://api.github.com/repos/${repo}/git/commits`, { method: "POST", headers, body: JSON.stringify({ message, tree: treeJson.sha, parents: [headSha] }) });
  const newCommit = (await newCommitRes.json()) as { sha?: string; message?: string };
  if (!newCommitRes.ok || !newCommit.sha) throw new HttpError(502, `GitHub commit failed: ${newCommit.message || newCommitRes.status}`);
  const updRes = await fetch(`https://api.github.com/repos/${repo}/git/refs/heads/${branch}`, { method: "PATCH", headers, body: JSON.stringify({ sha: newCommit.sha }) });
  if (!updRes.ok) throw new HttpError(502, `GitHub ref update failed (${updRes.status}). You may need to pull first.`);
  addAudit(user.id, "project.pushed", `Pushed "${project.name}" to ${repo}@${branch}`, { projectId: project.id, repo, branch, sha: newCommit.sha });
  persist();
  res.json({ ok: true, sha: newCommit.sha, url: `https://github.com/${repo}/commit/${newCommit.sha}` });
});

// ---------------------------------------------------------------------------
// Project preview + public serving
// ---------------------------------------------------------------------------
function findProjectFile(projectId: string, rel: string): { path: string; content: string } | null {
  const files = listProjectFiles(projectId);
  const clean = cleanPath(rel);
  if (!clean) return files.find((f) => f.path === "index.html") || files.find((f) => f.path.endsWith("index.html")) || files[0] || null;
  const exact = files.find((f) => f.path === clean);
  if (exact) return exact;
  return files.find((f) => f.path === `${clean}/index.html`) || files.find((f) => f.path.endsWith(`/${clean}`)) || null;
}

app.get("/api/projects/:id/preview", (req, res) => {
  const u = authUser(req);
  const project = state.projects.find((p) => p.id === req.params.id && (u ? p.userId === u.id : false));
  if (!project) throw new HttpError(404, "Project not found.");
  res.json({ files: listProjectFiles(project.id), entry: project.entry, versions: project.version });
});

app.get("/api/projects/:id/preview/*splat", (req, res) => {
  const user = authUser(req);
  const project = state.projects.find((p) => p.id === req.params.id);
  if (!project) throw new HttpError(404, "Project not found.");
  const isOwner = user?.id === project.userId;
  if (!isOwner && !project.shareSlug && !project.published) throw new HttpError(403, "This preview is private.");
  const rawSplat = (req.params as { splat?: string | string[] }).splat;
  const splat = Array.isArray(rawSplat) ? rawSplat.join("/") : rawSplat || "";
  const file = findProjectFile(project.id, splat);
  if (!file) {
    res.status(404).type("text/plain").send("Not found in this project.");
    return;
  }
  res.setHeader("Content-Type", mimeFor(file.path));
  res.setHeader("Cache-Control", "no-store");
  res.end(file.content);
});

function servePublishedBySlug(req: Request, res: Response, prefix: string): void {
  const rest = req.originalUrl.split("?")[0]!.slice(prefix.length);
  const slash = rest.indexOf("/");
  const slug = slash === -1 ? rest : rest.slice(0, slash);
  const rel = slash === -1 ? "" : rest.slice(slash + 1);
  const pub = state.published[slug];
  if (!pub) {
    res.status(404).type("text/html").send(`<!doctype html><meta charset="utf-8"><title>Not found</title><body style="font-family:system-ui;padding:40px"><h1>This link is not published</h1><p>It may have been unpublished by its owner.</p></body>`);
    return;
  }
  if (!rel || rel === "/") {
    const index = pub.files.find((f) => f.path === "index.html") || pub.files.find((f) => f.path.endsWith(".html")) || pub.files[0];
    if (!index) {
      res.status(404).type("text/plain").send("Empty site.");
      return;
    }
    res.setHeader("Content-Type", mimeFor(index.path));
    res.end(index.content);
    return;
  }
  const clean = cleanPath(rel);
  const file = pub.files.find((f) => f.path === clean) || pub.files.find((f) => f.path === `${clean}/index.html`);
  if (!file) {
    res.status(404).type("text/plain").send("Not found");
    return;
  }
  res.setHeader("Content-Type", mimeFor(file.path));
  res.end(file.content);
}

app.get("/pv/:slug/*splat", (req, res) => servePublishedBySlug(req, res, "/pv/"));
app.get("/pv/:slug", (req, res) => servePublishedBySlug(req, res, "/pv/"));
app.get("/p/:slug/*splat", (req, res) => servePublishedBySlug(req, res, "/p/"));
app.get("/p/:slug", (req, res) => servePublishedBySlug(req, res, "/p/"));

// Shared Library file view
app.get("/s/:slug", (req, res) => {
  const rec = Object.values(state.files).find((f) => f.rec.sharedSlug === req.params.slug && f.rec.published);
  if (!rec) {
    res.status(404).type("text/plain").send("This shared file is not available.");
    return;
  }
  const buf = Buffer.from(state.fileBlobs[rec.rec.id] || "", "base64");
  if (rec.rec.mime.startsWith("image/")) {
    res.setHeader("Content-Type", rec.rec.mime);
    res.end(buf);
    return;
  }
  if (rec.rec.mime.includes("json")) {
    try {
      const page = JSON.parse(buf.toString("utf8")) as { title?: string; body?: string };
      if (typeof page.body === "string" && page.title) {
        const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
        res.type("html").send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(page.title)}</title><body style="font-family:system-ui;max-width:720px;margin:40px auto;padding:0 20px;line-height:1.6;white-space:pre-wrap"><h1>${esc(page.title)}</h1>${esc(page.body)}</body>`);
        return;
      }
    } catch {
      /* fall through */
    }
  }
  res.setHeader("Content-Type", rec.rec.mime);
  res.end(buf);
});





// ===========================================================================
// INVITES & CREDITS
// ===========================================================================
app.get("/api/invites", (req, res) => {
  const user = requireUser(req);
  const mine = state.invites.filter((i) => i.inviterId === user.id);
  res.json({
    inviteCode: user.inviteCode,
    invites: mine.map((i) => {
      const invitee = i.inviteeId ? userById(i.inviteeId) : undefined;
      return {
        id: i.id,
        code: i.code,
        status: i.status,
        invitedName: invitee?.name,
        invitedEmailMasked: i.inviteeEmailHash ? i.inviteeEmailHash.slice(0, 8) : undefined,
        createdAt: i.createdAt,
        rewardDays: i.rewardDays,
        rewardCredits: i.rewardCredits,
        reason: i.reason,
      };
    }),
    economy: economy(),
    s2Until: user.s2Until,
    credits: user.credits,
    creditHistory: state.credits.filter((c) => c.userId === user.id).slice(0, 50),
    inviteUrl: `${PUBLIC_BASE || ""}/signup?invite=${user.inviteCode}`,
    dailyRewardAvailable: user.settings.dailyRewardClaimed !== dayKey(),
  });
});

app.post("/api/credits/daily", (req, res) => {
  const user = requireUser(req);
  const today = dayKey();
  if (user.settings.dailyRewardClaimed === today) throw new HttpError(429, "You already claimed today's reward. Come back tomorrow.");
  user.settings.dailyRewardClaimed = today;
  const amount = economy().dailyCreditReward;
  addCredits(user.id, amount, "Daily reward", "earn");
  res.json({ credits: user.credits, amount });
});

// Spend earned credits on S2 days. Never money, never a card.
app.post("/api/credits/s2", (req, res) => {
  const user = requireUser(req);
  const eco = economy();
  const requested = req.body?.days == null ? 7 : asInt(req.body.days, 7);
  const days = Math.max(1, Math.min(30, requested));
  const cost = days * eco.creditsPerS2Day;
  if (user.credits < cost) {
    throw new HttpError(
      402,
      `S2 for ${days} day(s) costs ${cost} credits and your balance is ${user.credits}. Claim your daily reward or invite a friend to earn more.`,
      "NOT_ENOUGH_CREDITS",
    );
  }
  addCredits(user.id, -cost, `S2 access for ${days} day(s)`, "spend");
  grantS2(user.id, days, `Redeemed ${cost} credits`);
  persist(true);
  res.json({ ok: true, days, cost, s2Until: user.s2Until, credits: user.credits, tier: getEffectiveTier(user) });
});

app.post("/api/invites/redeem/:code", (req, res) => {
  const user = requireUser(req);
  const code = String(req.params.code || "").trim().toUpperCase();
  const inviter = state.users.find((u) => u.inviteCode === code);
  if (!inviter || inviter.id === user.id) throw new HttpError(400, "That invite code is not valid.");
  const existing = state.invites.find((i) => i.inviteeId === user.id && i.status !== "rejected");
  if (existing) throw new HttpError(409, "You already used an invite.");
  state.invites.push({
    id: newId("inv"),
    code: inviter.inviteCode,
    inviterId: inviter.id,
    inviteeId: user.id,
    inviteeEmailHash: sha256(user.email),
    inviteeIpHash: user.lastIpHash,
    status: "pending",
    createdAt: now(),
  });
  persist();
  trySettleInvite(user);
  res.json({ ok: true, credits: user.credits });
});

/** Anti-abuse: distinct email, distinct network, daily reward cap, 7-day window. */
function trySettleInvite(invitee: User): void {
  const eco = economy();
  const nowTs = now();
  for (const rec of state.invites.filter((i) => i.inviteeId === invitee.id && i.status === "pending")) {
    const inviter = userById(rec.inviterId);
    if (!inviter) {
      rec.status = "rejected";
      rec.reason = "Inviter account deleted";
      continue;
    }
    if (inviter.email.toLowerCase() === invitee.email.toLowerCase()) {
      rec.status = "rejected";
      rec.reason = "Same email";
      continue;
    }
    if (inviter.lastIpHash && rec.inviteeIpHash && inviter.lastIpHash === rec.inviteeIpHash) {
      rec.status = "rejected";
      rec.reason = "Same network as the inviter";
      addAudit(inviter.id, "invite.rejected", "Invite rejected (same-network check)", { invitee: rec.id });
      continue;
    }
    if (invitee.createdAt < nowTs - 7 * 86400000) {
      rec.status = "rejected";
      rec.reason = "Invite older than 7 days";
      continue;
    }
    const rewardedToday = state.invites.filter(
      (i) => i.inviterId === inviter.id && i.settledAt && new Date(i.settledAt).toISOString().slice(0, 10) === dayKey(),
    ).length;
    if (rewardedToday >= eco.maxInvitesPerDay) {
      rec.reason = "Daily invite reward cap reached — settles later";
      continue;
    }
    const qualifiedBefore = state.invites.filter(
      (i) => i.inviterId === inviter.id && (i.status === "rewarded" || i.status === "signup"),
    ).length;
    const batchSize = Math.max(1, eco.invitesPerReward);
    if ((qualifiedBefore + 1) % batchSize !== 0) {
      rec.status = "signup";
      rec.reason = `Counted (${(qualifiedBefore + 1) % batchSize}/${batchSize} invites toward the next reward)`;
      addAudit(inviter.id, "invite.counted", "Invite counted toward S2 reward", { invitee: rec.id });
      persist();
      continue;
    }
    rec.status = "rewarded";
    rec.settledAt = nowTs;
    rec.rewardDays = eco.inviteRewardDays;
    rec.rewardCredits = Math.round((eco.creditsPerS2Day * eco.inviteRewardDays) / 2);
    grantS2(inviter.id, eco.inviteRewardDays, "Invite reward");
    addCredits(inviter.id, rec.rewardCredits, "Invited a friend", "earn");
    addCredits(invitee.id, 10, "Joined from an invite", "earn");
    addNotification(inviter.id, "info", "Invite reward unlocked", `S2 +${eco.inviteRewardDays} day(s) and +${rec.rewardCredits} credits.`);
    addAudit(inviter.id, "invite.rewarded", "Invite rewarded", { invitee: rec.inviteeEmailHash?.slice(0, 8) });
    persist();
  }
}

// ===========================================================================
// USAGE
// ===========================================================================
app.get("/api/usage", (req, res) => {
  const user = requireUser(req);
  const tier = getEffectiveTier(user);
  const limits = tierLimits(tier);
  const usedToday = todayUsageCount(user.id);
  const perJolt: Record<string, { requests: number; tokens: number; tasksDone: number }> = {};
  for (const u of state.usage.filter((x) => x.userId === user.id)) {
    const key = u.joltId || "none";
    perJolt[key] = perJolt[key] || { requests: 0, tokens: 0, tasksDone: 0 };
    perJolt[key]!.requests++;
    perJolt[key]!.tokens += u.tokensIn + u.tokensOut;
  }
  for (const t of state.tasks.filter((x) => x.userId === user.id && x.status === "done")) {
    perJolt[t.joltId] = perJolt[t.joltId] || { requests: 0, tokens: 0, tasksDone: 0 };
    perJolt[t.joltId]!.tasksDone++;
  }
  const byModel: Record<string, number> = {};
  for (const u of state.usage.filter((x) => x.userId === user.id)) byModel[u.model] = (byModel[u.model] || 0) + 1;
  res.json({
    tier,
    limits,
    usedToday,
    remainingToday: Math.max(0, limits.dailyRequests - usedToday),
    resetsAtUtcMidnight: true,
    s2Until: user.s2Until,
    s2Active: tier === "s2",
    credits: user.credits,
    invites: state.invites.filter((i) => i.inviterId === user.id).length,
    perJolt: joltsOf(user.id).map((j) => ({ joltId: j.id, name: j.name, avatar: j.avatar, ...(perJolt[j.id] || { requests: 0, tokens: 0, tasksDone: 0 }) })),
    byModel,
    queueDepth: queue.pending(),
    providers: providerStatus(),
  });
});

// ===========================================================================
// NOTIFICATIONS & SUGGESTIONS
// ===========================================================================
app.get("/api/notifications", (req, res) => {
  const user = requireUser(req);
  res.json({ notifications: state.notifications.filter((n) => n.userId === user.id).slice(0, 60) });
});

app.post("/api/notifications/read", (req, res) => {
  const user = requireUser(req);
  for (const n of state.notifications.filter((n) => n.userId === user.id)) n.read = true;
  persist();
  res.json({ ok: true });
});

app.get("/api/suggestions", (req, res) => {
  const user = requireUser(req);
  res.json({ suggestions: state.suggestions.filter((s) => s.userId === user.id && !s.dismissedAt).slice(0, 10) });
});

app.post("/api/suggestions/:id/dismiss", (req, res) => {
  const user = requireUser(req);
  const s = state.suggestions.find((x) => x.id === req.params.id && x.userId === user.id);
  if (s) {
    s.dismissedAt = now();
    persist();
  }
  res.json({ ok: true });
});

// ===========================================================================
// SUPPORT / REPORTS
// ===========================================================================
app.post("/api/report", (req, res) => {
  const user = requireUser(req);
  const detail = asString(req.body?.detail, 4000).trim();
  if (!detail) throw new HttpError(400, "Describe the problem.");
  state.reports.push({ id: newId("rep"), userId: user.id, category: asString(req.body?.category, 40) || "other", detail, status: "open", at: now() });
  addAudit(user.id, "report.filed", detail.slice(0, 120));
  persist();
  res.json({ ok: true });
});

// ===========================================================================
// ADMIN
// ===========================================================================
app.get("/api/admin/stats", (req, res) => {
  requireAdmin(req);
  const users = state.users;
  const last7d = now() - 7 * 86400000;
  res.json({
    users: users.length,
    active7d: users.filter((u) => u.lastActiveAt > last7d).length,
    s2Active: users.filter((u) => getEffectiveTier(u) === "s2").length,
    jolts: state.jolts.length,
    tasks: state.tasks.length,
    tasksDone: state.tasks.filter((t) => t.status === "done").length,
    messages: state.messages.length,
    projects: state.projects.length,
    files: Object.keys(state.files).length,
    connectors: state.connectors.length,
    skills: state.skills.length,
    invites: state.invites.length,
    rewardedInvites: state.invites.filter((i) => i.status === "rewarded").length,
    queue: { pending: queue.pending(), active: queue.activeCount() },
    browser: browserRuntime.browserRuntimeStatus(),
    providers: providerStatus(),
    economy: economy(),
    signupsOpen: settings().signupsOpen !== false,
    maintenance: settings().maintenance === true,
    flags: settings().flags,
    reports: state.reports,
    announcements: state.announcements,
    recentUsers: users.slice(-20).reverse().map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      createdAt: u.createdAt,
      s2Until: u.s2Until,
      credits: u.credits,
      suspended: u.suspended,
      isAdmin: u.isAdmin,
      lastActiveAt: u.lastActiveAt,
    })),
    usageByDay: Array.from({ length: 14 }, (_, i) => {
      const d = new Date(now() - (13 - i) * 86400000).toISOString().slice(0, 10);
      const count = Object.values(state.daily).reduce((sum, m) => sum + (m[d] || 0), 0);
      return { day: d, requests: count };
    }),
  });
});

app.get("/api/admin/users", (req, res) => {
  requireAdmin(req);
  const q = String(req.query.q || "").toLowerCase();
  let users = state.users;
  if (q) users = users.filter((u) => u.email.toLowerCase().includes(q) || u.name.toLowerCase().includes(q));
  res.json({
    users: users.map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      isAdmin: u.isAdmin,
      suspended: u.suspended,
      createdAt: u.createdAt,
      s2Until: u.s2Until,
      credits: u.credits,
      inviteCode: u.inviteCode,
      lastActiveAt: u.lastActiveAt,
    })),
  });
});

app.post("/api/admin/users/:id/suspend", (req, res) => {
  requireAdmin(req);
  const u = userById(req.params.id);
  if (!u) throw new HttpError(404, "User not found.");
  u.suspended = Boolean(req.body?.suspended);
  if (u.suspended) state.sessions = state.sessions.filter((s) => s.userId !== u.id);
  addAudit(u.id, "admin.suspend", u.suspended ? "Account suspended" : "Account unsuspended", {}, "admin");
  persist();
  res.json({ ok: true });
});

app.post("/api/admin/users/:id/tier", (req, res) => {
  requireAdmin(req);
  const u = userById(req.params.id);
  if (!u) throw new HttpError(404, "User not found.");
  const days = asInt(req.body?.days, 0);
  if (days > 0) {
    grantS2(u.id, days, "Granted by operator");
  } else {
    u.s2Until = 0;
    addAudit(u.id, "admin.tier_revoked", "S2 revoked", {}, "admin");
  }
  persist();
  res.json({ ok: true, s2Until: u.s2Until });
});

app.post("/api/admin/users/:id/credits", (req, res) => {
  requireAdmin(req);
  const u = userById(req.params.id);
  if (!u) throw new HttpError(404, "User not found.");
  const delta = asInt(req.body?.delta, 0);
  addCredits(u.id, delta, req.body?.reason || "Operator adjustment", delta >= 0 ? "grant" : "adjust");
  res.json({ ok: true, credits: u.credits });
});

app.post("/api/admin/announcement", (req, res) => {
  requireAdmin(req);
  const text = asString(req.body?.text, 400);
  (settings() as Record<string, unknown>).announcement = text;
  if (text.trim()) {
    state.announcements.unshift({ id: newId("ann"), text, at: now(), author: "Operator" });
    if (state.announcements.length > 20) state.announcements.pop();
  }
  persist();
  res.json({ ok: true });
});

app.patch("/api/admin/settings", (req, res) => {
  requireAdmin(req);
  const b = req.body || {};
  const s = settings() as Record<string, unknown>;
  if (typeof b.signupsOpen === "boolean") s.signupsOpen = b.signupsOpen;
  if (typeof b.maintenance === "boolean") s.maintenance = b.maintenance;
  if (b.flags && typeof b.flags === "object") {
    const flags = { ...(settings().flags as Record<string, boolean>) };
    for (const k of Object.keys(flags)) {
      if (typeof (b.flags as Record<string, unknown>)[k] === "boolean") flags[k] = Boolean((b.flags as Record<string, unknown>)[k]);
    }
    s.flags = flags;
  }
  if (b.economy && typeof b.economy === "object") {
    const eco = economy();
    for (const k of Object.keys(ECONOMY_DEFAULTS)) {
      const v = Number((b.economy as Record<string, unknown>)[k]);
      if (Number.isFinite(v) && v >= 0) (eco as unknown as Record<string, number>)[k] = v;
    }
    s.economy = eco;
  }
  persist();
  res.json({ ok: true, economy: economy() });
});

app.post("/api/admin/reports/:id/resolve", (req, res) => {
  requireAdmin(req);
  const rec = state.reports.find((r) => r.id === req.params.id);
  if (!rec) throw new HttpError(404, "Report not found.");
  rec.status = "resolved";
  persist();
  res.json({ ok: true });
});

// ===========================================================================
// STATIC: the web app
// ===========================================================================
const WEB_DIST = path.join(__dirname, "..", "public");
app.use(express.static(WEB_DIST, { index: false, maxAge: "1h" }));

app.use((req, res, next) => {
  if (req.method !== "GET" || req.path.startsWith("/api/")) return next();
  res.sendFile(path.join(WEB_DIST, "index.html"), (err) => {
    if (err) next(err);
  });
});

app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Not found" });
});

app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return;
  }
  const message = err instanceof Error ? err.message : String(err);
  console.error("[error]", req.method, req.path, message);
  res.status(500).json({ error: "Something went wrong on our side. Try again in a moment." });
});

// ---------------------------------------------------------------------------
// Server loop: routines tick, expired approvals expire, stale sessions drop.
// ---------------------------------------------------------------------------
setInterval(() => {
  try {
    tickRoutines();
    for (const a of state.approvals) {
      if (a.status === "pending" && a.expiresAt < now()) {
        a.status = "expired";
        const task = a.taskId ? state.tasks.find((t) => t.id === a.taskId) : undefined;
        if (task && task.status === "needs_approval") {
          task.status = "blocked";
          task.error = "The approval request expired. Ask the jolt to try again.";
          task.approvalId = null;
          task.pendingApproval = null;
          task.activity.push({ at: now(), text: "Approval expired", kind: "expire" });
        }
      }
    }
    state.passwordResets = state.passwordResets.filter((r) => r.expiresAt > now());
    state.sessions = state.sessions.filter((s) => s.expiresAt > now());
    persist();
  } catch (err) {
    console.error("[loop]", err);
  }
}, 30_000).unref?.();

process.on("SIGTERM", () => {
  void browserRuntime.shutdownAll().then(() => process.exit(0));
});
process.on("SIGINT", () => {
  void browserRuntime.shutdownAll().then(() => process.exit(0));
});

const server = http.createServer(app as never);
const wss = new WebSocketServer({ server, path: "/ws/browser" });
wss.on("connection", (socket, req) => {
  const url = new URL(req.url || "/", "http://x");
  const joltId = url.searchParams.get("joltId") || "";
  const token = url.searchParams.get("token") || bearerToken(req as unknown as Request) || "";
  const user = userBySessionToken(token);
  const jolt = user ? joltById(user.id, joltId) : undefined;
  if (!user || !jolt) {
    socket.close(4001, "unauthorized");
    return;
  }
  socket.send(JSON.stringify({ type: "hello", joltId }));
  socket.on("message", (data) => {
    void (async () => {
      try {
        const msg = JSON.parse(String(data)) as { type: string; [k: string]: unknown };
        if (msg.type === "ping") {
          socket.send(JSON.stringify({ type: "pong", at: now() }));
          return;
        }
        if (msg.type === "wake") {
          await wakeJoltComputer(user.id, joltId);
          socket.send(JSON.stringify({ type: "awake", awake: true }));
          return;
        }
        if (msg.type === "frame") {
          const s = browserRuntime.getSession(user.id, joltId);
          if (!s) {
            socket.send(JSON.stringify({ type: "frame", awake: false }));
            return;
          }
          const shot = await browserRuntime.screenshotToBase64(s);
          socket.send(JSON.stringify({ type: "frame", awake: true, image: shot ? `data:image/jpeg;base64,${shot}` : null, url: s.page.url(), takeOver: s.takeOver, ts: now() }));
          return;
        }
        if (msg.type === "input") {
          const kind = String(msg.kind || "");
          if (kind === "click") await browserRuntime.userClick(user.id, joltId, Number(msg.x) || 0, Number(msg.y) || 0);
          else if (kind === "type") await browserRuntime.userType(user.id, joltId, String(msg.text || "").slice(0, 500));
          else if (kind === "key") await browserRuntime.userKey(user.id, joltId, String(msg.key || "Enter"));
          else if (kind === "navigate") await browserRuntime.userNavigate(user.id, joltId, String(msg.url || ""));
          else if (kind === "handback") await browserRuntime.userHandBack(user.id, joltId);
          else if (kind === "scroll") {
            const s = browserRuntime.getSession(user.id, joltId);
            if (s) await s.page.mouse.wheel(0, Number(msg.dy) || 500);
          }
          const s2 = browserRuntime.getSession(user.id, joltId);
          const shot = s2 ? await browserRuntime.screenshotToBase64(s2) : "";
          socket.send(JSON.stringify({ type: "frame", awake: true, image: shot ? `data:image/jpeg;base64,${shot}` : null, url: s2?.page.url() || "", takeOver: s2?.takeOver || false, ts: now() }));
          return;
        }
        if (msg.type === "sleep") {
          await browserRuntime.sleepJolt(user.id, joltId);
          socket.send(JSON.stringify({ type: "frame", awake: false }));
          return;
        }
      } catch (err) {
        socket.send(JSON.stringify({ type: "error", error: err instanceof Error ? err.message.slice(0, 200) : String(err) }));
      }
    })();
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`jolts server on :${PORT} (data: ${DATA_DIR})`);
  console.log(`browser runtime: ${JSON.stringify(browserRuntime.browserRuntimeStatus())}`);
  console.log(`providers: ${JSON.stringify(providerStatus())}`);
});

export { app, server };

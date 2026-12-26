import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { DATA_DIR, HttpError, now } from "./util.ts";
import { persist, state, type Jolt, type User } from "./db.ts";

// ---------------------------------------------------------------------------
// Real Chromium, one isolated persistent profile per jolt.
// wake when working / sleep when idle; state restored on wake.
// ---------------------------------------------------------------------------

interface Session {
  context: BrowserContext;
  page: Page;
  userId: string;
  joltId: string;
  lastUsedAt: number;
  idleTimer?: NodeJS.Timeout;
  takeOver: boolean;
}

const sessions = new Map<string, Session>(); // key = `${userId}:${joltId}`
let browserPromise: Promise<Browser> | null = null;

const IDLE_SLEEP_MS = Number(process.env.BROWSER_IDLE_MS || 120_000);
const MAX_AWAKE_PER_USER_DEFAULT = 1;

export function browserRuntimeStatus() {
  return {
    engine: process.env.BROWSER_ENGINE || "chromium",
    executable: findChromium(),
    available: Boolean(findChromium()),
    awake: sessions.size,
    idleSleepMs: IDLE_SLEEP_MS,
  };
}

function findChromium(): string | null {
  const candidates = [
    process.env.CHROMIUM_PATH,
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/root/.cache/ms-playwright/chromium-1193/chrome-linux/chrome",
  ].filter(Boolean) as string[];
  // Also scan playwright cache (version-agnostic).
  try {
    const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || "/root/.cache/ms-playwright";
    if (fs.existsSync(cache)) {
      for (const dir of fs.readdirSync(cache)) {
        if (dir.startsWith("chromium-")) {
          const p = path.join(cache, dir, "chrome-linux", "chrome");
          if (fs.existsSync(p)) candidates.push(p);
        }
      }
    }
  } catch {
    /* ignore */
  }
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch {
      /* ignore */
    }
  }
  return null;
}

async function getBrowser(): Promise<Browser> {
  const executablePath = findChromium();
  if (!executablePath) {
    throw new HttpError(503, "Chromium is not installed on this server. The browser runtime runs in the server container (not on mobile hosts).");
  }
  if (!browserPromise) {
    browserPromise = chromium.launch({
      executablePath,
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--disable-setuid-sandbox"],
    });
  }
  return browserPromise;
}

export function profileDir(userId: string, joltId: string): string {
  return path.join(DATA_DIR, "profiles", userId, joltId);
}

function sessionKey(userId: string, joltId: string): string {
  return `${userId}:${joltId}`;
}

export function isAwake(userId: string, joltId: string): boolean {
  return sessions.has(sessionKey(userId, joltId));
}

export function touchIdle(session: Session): void {
  session.lastUsedAt = now();
  if (session.idleTimer) clearTimeout(session.idleTimer);
  session.idleTimer = setTimeout(() => {
    void sleepJolt(session.userId, session.joltId, 0);
  }, IDLE_SLEEP_MS);
}

export async function ensureAwake(user: User, jolt: Jolt): Promise<Session> {
  const key = sessionKey(user.id, jolt.id);
  const existing = sessions.get(key);
  if (existing) {
    existing.takeOver = false;
    touchIdle(existing);
    jolt.computer.state = "awake";
    persist();
    return existing;
  }
  const browser = await getBrowser();
  const dir = profileDir(user.id, jolt.id);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  // Permissions: profile is private to this jolt. Tighten to 0700 where the filesystem allows.
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    /* best effort */
  }
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    userAgent:
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    locale: "en-US",
    timezoneId: "UTC",
    storageState: restoreStorage(user.id, jolt.id, dir),
    acceptDownloads: true,
  });
  const page = await context.newPage();
  const session: Session = { context, page, userId: user.id, joltId: jolt.id, lastUsedAt: now(), takeOver: false };
  sessions.set(key, session);
  wireSession(session, jolt);
  touchIdle(session);
  jolt.computer.state = "awake";
  jolt.computer.lastActiveAt = now();
  jolt.computer.sessionCount = (jolt.computer.sessionCount || 0) + 1;
  jolt.computer.tabs = [{ id: "tab-1", url: page.url(), title: "New tab" }];
  persist();
  return session;
}

function storageFile(userId: string, joltId: string, dir: string): string {
  return path.join(dir, "storage.json");
}

function restoreStorage(userId: string, joltId: string, dir: string) {
  try {
    const f = storageFile(userId, joltId, dir);
    if (fs.existsSync(f)) {
      return JSON.parse(fs.readFileSync(f, "utf8"));
    }
  } catch {
    /* corrupted storage: start clean */
  }
  return undefined;
}

async function saveStorage(session: Session): Promise<void> {
  try {
    const dir = profileDir(session.userId, session.joltId);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const storage = await session.context.storageState();
    fs.writeFileSync(storageFile(session.userId, session.joltId, dir), JSON.stringify(storage), { mode: 0o600 });
  } catch {
    /* ignore */
  }
}

function wireSession(session: Session, jolt: Jolt): void {
  const { page } = session;
  const urlRef = { current: page.url() };
  const updateUrl = async () => {
    try {
      const url = session.page.url();
      if (url && url !== urlRef.current) {
        urlRef.current = url;
        jolt.computer.currentUrl = url;
        const idx = jolt.computer.tabs.findIndex((t) => t.id === "tab-1");
        if (idx >= 0) {
          jolt.computer.tabs[idx]!.url = url;
        } else {
          jolt.computer.tabs = [{ id: "tab-1", url, title: "" }];
        }
        persist();
      }
    } catch {
      /* ignore */
    }
  };
  page.on("framenavigated", () => void updateUrl());
  page.on("load", () => void updateUrl());
  // Downloads land in this jolt's own workspace folder.
  page.on("download", (download) => {
    void (async () => {
      try {
        const dir = path.join(profileDir(session.userId, session.joltId), "downloads");
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        const name = download.suggestedFilename().replace(/[^\w.\-]+/g, "_").slice(0, 80) || "download";
        const target = path.join(dir, `${Date.now()}-${name}`);
        await download.saveAs(target);
      } catch {
        /* ignore */
      }
    })();
  });
  page.on("dialog", (dialog) => {
    void dialog.dismiss().catch(() => {});
  });
}

export async function sleepJolt(userId: string, joltId: string, _delayMs = 0): Promise<void> {
  const key = sessionKey(userId, joltId);
  const session = sessions.get(key);
  const jolt = state.jolts.find((j) => j.id === joltId && j.userId === userId);
  if (session) {
    if (session.idleTimer) clearTimeout(session.idleTimer);
    if (session.takeOver) {
      // Never sleep while the user has taken over.
      touchIdle(session);
      return;
    }
    try {
      await saveStorage(session);
    } catch {
      /* ignore */
    }
    try {
      await session.context.close();
    } catch {
      /* ignore */
    }
    sessions.delete(key);
  }
  if (jolt) {
    jolt.computer.state = "sleeping";
    persist();
  }
}

export async function sleepAllForUser(userId: string, exceptJoltId?: string): Promise<void> {
  for (const key of [...sessions.keys()]) {
    const s = sessions.get(key);
    if (s && s.userId === userId && s.joltId !== exceptJoltId) {
      await sleepJolt(userId, s.joltId);
    }
  }
}

export async function shutdownAll(): Promise<void> {
  for (const s of sessions.values()) {
    if (s.idleTimer) clearTimeout(s.idleTimer);
    try {
      await saveStorage(s);
      await s.context.close();
    } catch {
      /* ignore */
    }
  }
  sessions.clear();
}

export function getSession(userId: string, joltId: string): Session | undefined {
  return sessions.get(sessionKey(userId, joltId));
}

export function markTakeOver(userId: string, joltId: string, on: boolean): void {
  const s = getSession(userId, joltId);
  if (s) s.takeOver = on;
}

export interface BrowserActionInput {
  action: string;
  url?: string;
  selector?: string;
  text?: string;
  key?: string;
}

export interface BrowserActionResult {
  ok: boolean;
  observation: string;
  url: string;
  title?: string;
  screenshot?: string;
  tabs?: { id: string; url: string; title: string }[];
}

function assertSafeUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new HttpError(400, "That is not a valid URL.");
  }
  if (!["http:", "https:"].includes(u.protocol)) {
    throw new HttpError(400, "Only http(s) URLs can be opened in the jolt browser.");
  }
  const host = u.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host) || host === "::1") {
    throw new HttpError(400, "Private network addresses cannot be opened from a jolt browser.");
  }
  return u.toString();
}

const SECRET_INPUT_RE = /^(input\[type=["']?password["']?\]|input\[autocomplete=["']?(one-time-code|cc-number|current-password)["']?\])$/i;

export async function agentBrowserAction(user: User, jolt: Jolt, action: string, input: Record<string, unknown>): Promise<BrowserActionResult> {
  const session = await ensureAwake(user, jolt);
  const page = session.page;
  const act = String(action || "open");
  try {
    switch (act) {
      case "open": {
        const url = assertSafeUrl(String(input.url || "about:blank"));
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => {});
        await page.waitForTimeout(700);
        const title = await page.title().catch(() => "");
        const text = (await page.locator("body").innerText({ timeout: 4000 }).catch(() => "")) || "";
        const shot = await screenshotToBase64(session);
        jolt.computer.currentUrl = page.url();
        touchIdle(session);
        return { ok: true, observation: `Opened ${page.url()}\nTitle: ${title}\nVisible text:\n${text.slice(0, 4000)}`, url: page.url(), title, screenshot: shot };
      }
      case "click": {
        const sel = String(input.selector || "");
        if (!sel) return { ok: false, observation: "selector is required for click", url: page.url() };
        await page.locator(sel).first().click({ timeout: 8000 });
        await page.waitForTimeout(600);
        const shot = await screenshotToBase64(session);
        touchIdle(session);
        return { ok: true, observation: `Clicked ${sel}. Now at ${page.url()}`, url: page.url(), screenshot: shot };
      }
      case "type": {
        const sel = String(input.selector || "");
        if (!sel) return { ok: false, observation: "selector is required for type", url: page.url() };
        if (SECRET_INPUT_RE.test(sel.trim())) {
          return {
            ok: false,
            observation: "Refusing to type into a password or payment field. Ask the user to use Take over in the Computer panel to enter it themselves.",
            url: page.url(),
          };
        }
        await page.locator(sel).first().fill(String(input.text || ""), { timeout: 8000 });
        await page.waitForTimeout(300);
        touchIdle(session);
        return { ok: true, observation: `Typed into ${sel}.`, url: page.url() };
      }
      case "press": {
        await page.keyboard.press(String(input.key || "Enter"));
        await page.waitForTimeout(500);
        touchIdle(session);
        return { ok: true, observation: `Pressed ${String(input.key || "Enter")}.`, url: page.url(), screenshot: await screenshotToBase64(session) };
      }
      case "scroll": {
        await page.mouse.wheel(0, 700);
        await page.waitForTimeout(400);
        touchIdle(session);
        return { ok: true, observation: "Scrolled down.", url: page.url(), screenshot: await screenshotToBase64(session) };
      }
      case "extract": {
        const sel = String(input.selector || "");
        const text = sel
          ? await page.locator(sel).first().innerText({ timeout: 5000 }).catch(() => "")
          : await page.locator("body").innerText({ timeout: 5000 }).catch(() => "");
        const links = await page
          .locator("a[href]")
          .evaluateAll((els) => els.slice(0, 30).map((e) => ({ text: (e.textContent || "").trim().slice(0, 80), href: (e as HTMLAnchorElement).href })))
          .catch(() => []);
        touchIdle(session);
        return {
          ok: true,
          observation: `${text.slice(0, 6000)}\n\nLinks:\n${links.map((l) => `- ${l.text}: ${l.href}`).join("\n")}`,
          url: page.url(),
        };
      }
      case "tabs": {
        const tabs = await session.context.pages().then((pages) => pages.map((p, i) => ({ id: `tab-${i + 1}`, url: p.url(), title: "" })));
        jolt.computer.tabs = tabs;
        persist();
        return { ok: true, observation: tabs.map((t) => `${t.id}: ${t.url}`).join("\n"), url: page.url(), tabs };
      }
      case "back": {
        await page.goBack({ waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => {});
        touchIdle(session);
        return { ok: true, observation: `Went back to ${page.url()}`, url: page.url(), screenshot: await screenshotToBase64(session) };
      }
      default:
        return { ok: false, observation: `Unknown browser action: ${act}`, url: page.url() };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, observation: `Browser action failed: ${message.slice(0, 300)}`, url: page.url(), screenshot: await screenshotToBase64(session) };
  }
}

export async function screenshotToBase64(session: Session): Promise<string> {
  try {
    const buf = await session.page.screenshot({ type: "jpeg", quality: 72, timeout: 8000 });
    return buf.toString("base64");
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------------------
// User take-over: the user drives the live browser from the Computer panel.
// Coordinates are viewport CSS pixels (1280x800 logical viewport).
// ---------------------------------------------------------------------------
export async function userClick(userId: string, joltId: string, x: number, y: number): Promise<void> {
  const s = getSession(userId, joltId);
  if (!s) throw new HttpError(409, "Browser is asleep. Wake it first.");
  s.takeOver = true;
  touchIdle(s);
  await s.page.mouse.click(x, y);
}

export async function userType(userId: string, joltId: string, text: string): Promise<void> {
  const s = getSession(userId, joltId);
  if (!s) throw new HttpError(409, "Browser is asleep. Wake it first.");
  s.takeOver = true;
  touchIdle(s);
  await s.page.keyboard.type(text, { delay: 5 });
}

export async function userKey(userId: string, joltId: string, key: string): Promise<void> {
  const s = getSession(userId, joltId);
  if (!s) throw new HttpError(409, "Browser is asleep. Wake it first.");
  s.takeOver = true;
  touchIdle(s);
  await s.page.keyboard.press(key);
}

export async function userNavigate(userId: string, joltId: string, url: string): Promise<void> {
  const s = getSession(userId, joltId);
  if (!s) throw new HttpError(409, "Browser is asleep. Wake it first.");
  s.takeOver = true;
  touchIdle(s);
  await s.page.goto(assertSafeUrl(url), { waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => {});
}

export async function userHandBack(userId: string, joltId: string): Promise<void> {
  const s = getSession(userId, joltId);
  if (!s) return;
  s.takeOver = false;
  await saveStorage(s);
  touchIdle(s);
  const jolt = state.jolts.find((j) => j.id === joltId && j.userId === userId);
  if (jolt) {
    jolt.status = "idle";
    jolt.statusNote = "Handed back — ready";
    persist();
  }
}

export function clearJoltProfile(userId: string, joltId: string): void {
  try {
    fs.rmSync(profileDir(userId, joltId), { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

export function exportProfileInfo(userId: string, joltId: string) {
  const dir = profileDir(userId, joltId);
  let bytes = 0;
  let files = 0;
  try {
    const walk = (d: string) => {
      for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, entry.name);
        if (entry.isDirectory()) walk(p);
        else {
          files++;
          bytes += fs.statSync(p).size;
        }
      }
    };
    if (fs.existsSync(dir)) walk(dir);
  } catch {
    /* ignore */
  }
  return { exists: fs.existsSync(dir), files, bytes };
}

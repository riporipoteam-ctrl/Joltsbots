// jolts updates itself: on launch and whenever the app comes back to the foreground it checks the
// update host, downloads a newer version in the background, and switches to it right away.
import { AppState } from "react-native";
import * as Updates from "expo-updates";

/** The JS version this bundle carries; bump with app.json "version" on every release. */
export const JOLTS_JS_VERSION = "1.0.45";
let busy = false;
/** What the last update check did, shown in Settings so a stuck update can be diagnosed. */
export let updateStatus = "not checked yet";
export function runningVersionLabel(): string {
  const id = Updates.updateId ? Updates.updateId.slice(0, 8) : "built-in";
  const when = Updates.createdAt ? Updates.createdAt.toISOString().slice(0, 16).replace("T", " ") : "";
  return `jolts ${JOLTS_JS_VERSION} · ${id}${when ? ` · ${when}` : ""} · runtime ${Updates.runtimeVersion ?? "?"}${Updates.isEmergencyLaunch ? " · emergency launch" : ""}`;
}
export async function checkForJoltsUpdateNow(): Promise<string> {
  lastCheck = 0;
  await check();
  return updateStatus;
}
let lastCheck = 0;

async function check() {
  if (!Updates.isEnabled) updateStatus = "updates are off in this build";
  if (busy || __DEV__ || !Updates.isEnabled) return;
  if (Date.now() - lastCheck < 60_000) return;
  busy = true;
  lastCheck = Date.now();
  try {
    updateStatus = "checking…";
    const result = await Updates.checkForUpdateAsync();
    if (!result.isAvailable) {
      updateStatus = `up to date (${result.reason ?? "no newer version"})`;
      return;
    }
    updateStatus = "downloading…";
    const fetched = await Updates.fetchUpdateAsync();
    updateStatus = fetched.isNew ? "restarting into the new version…" : "downloaded, nothing new";
    if (fetched.isNew) await Updates.reloadAsync();
  } catch (e) {
    // Offline or the host is unreachable: try again next time.
    updateStatus = `failed: ${e instanceof Error ? e.message.slice(0, 120) : String(e).slice(0, 120)}`;
  } finally {
    busy = false;
  }
}

let started = false;
export function startSelfUpdate() {
  if (started) return;
  started = true;
  setTimeout(() => void check(), 2500);
  AppState.addEventListener("change", (state) => {
    if (state === "active") void check();
  });
}

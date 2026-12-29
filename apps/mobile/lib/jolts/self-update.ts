// jolts updates itself: on launch and whenever the app comes back to the foreground it checks the
// update host, downloads a newer version in the background, and switches to it right away.
import { AppState } from "react-native";
import * as Updates from "expo-updates";

let busy = false;
let lastCheck = 0;

async function check() {
  if (busy || __DEV__ || !Updates.isEnabled) return;
  if (Date.now() - lastCheck < 60_000) return;
  busy = true;
  lastCheck = Date.now();
  try {
    const result = await Updates.checkForUpdateAsync();
    if (!result.isAvailable) return;
    const fetched = await Updates.fetchUpdateAsync();
    if (fetched.isNew) await Updates.reloadAsync();
  } catch {
    // Offline or the host is unreachable: try again next time.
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

// Settings → Usage: what's left of the free Jolts S2 and voice-call allowances.
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { SettingsGroup, SettingsRow } from "../../components/settings/settings-group";
import { firebaseAuth } from "./firebase";
import { checkForJoltsUpdateNow, runningVersionLabel, updateStatus } from "./self-update";
import { PLAN_NAME, PLAN_LIMITS } from "./plans";
import { type UsageStatus, nextReset, usageStatus } from "./usage";

/** A text progress bar, e.g. ▰▰▰▱▱▱▱▱▱▱ */
const bar = (used: number, of: number) => {
  const n = Math.min(10, Math.round((used / of) * 10));
  return "▰".repeat(n) + "▱".repeat(10 - n);
};
const day = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });

export function JoltsUsageGroup() {
  const [status, setStatus] = useState<UsageStatus | null>(null);
  const [update, setUpdate] = useState(updateStatus);
  useFocusEffect(
    useCallback(() => {
      const uid = firebaseAuth().currentUser?.uid;
      if (uid) void usageStatus(uid).then(setStatus).catch(() => undefined);
      setUpdate(updateStatus);
    }, []),
  );
  const limits = status?.limits ?? PLAN_LIMITS.free;
  const unlimited = status?.plan === "max";
  const left = (limit: number, used: number | undefined) =>
    unlimited ? "Unlimited" : `${Math.max(0, limit - (used ?? 0))} of ${limit} left`;
  return (
    <SettingsGroup
      footer={`Your plan: ${PLAN_NAME[status?.plan ?? "free"]} · earn Jolt coins in Plans for more. Jolts S1 is unlimited. S2 resets ${day(nextReset("month"))}. Weekly voice resets ${day(nextReset("week"))}.`}
    >
      <SettingsRow
        key="version"
        title="App version"
        detail={`${runningVersionLabel()} · ${update} · tap to check now`}
        onPress={() => void checkForJoltsUpdateNow().then(setUpdate)}
      />
      <SettingsRow key="week" title="This week" detail={bar(status?.msgWeekUsed ?? 0, 500)} value={`${status?.msgWeekUsed ?? 0} messages`} />
      <SettingsRow key="s1" title="Jolts S1" detail="Default model · live web search" value="Unlimited" />
      <SettingsRow key="s2" title="Jolts S2 · this month" detail={`${unlimited ? "" : bar(status?.s2Used ?? 0, limits.s2Monthly)}  Stronger reasoning`} value={left(limits.s2Monthly, status?.s2Used)} />
      <SettingsRow key="vd" title="Voice messages · today" value={left(limits.voiceDaily, status?.voiceDayUsed)} />
      <SettingsRow key="vw" title="Voice messages · this week" detail={unlimited ? undefined : bar(status?.voiceWeekUsed ?? 0, limits.voiceWeekly)} value={left(limits.voiceWeekly, status?.voiceWeekUsed)} />
    </SettingsGroup>
  );
}

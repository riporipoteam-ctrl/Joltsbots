// Settings → Usage: what's left of the free Jolts S2 and voice-call allowances.
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { SettingsGroup, SettingsRow } from "../../components/settings/settings-group";
import { firebaseAuth } from "./firebase";
import { LIMITS, type UsageStatus, nextReset, usageStatus } from "./usage";

const day = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });

export function JoltsUsageGroup() {
  const [status, setStatus] = useState<UsageStatus | null>(null);
  useFocusEffect(
    useCallback(() => {
      const uid = firebaseAuth().currentUser?.uid;
      if (uid) void usageStatus(uid).then(setStatus).catch(() => undefined);
    }, []),
  );
  const left = (limit: number, used: number | undefined) => `${Math.max(0, limit - (used ?? 0))} of ${limit} left`;
  return (
    <SettingsGroup footer={`Jolts S1 is unlimited. S2 resets ${day(nextReset("month"))}. Weekly voice resets ${day(nextReset("week"))}.`}>
      <SettingsRow key="s1" title="Jolts S1" detail="Default model · live web search" value="Unlimited" />
      <SettingsRow key="s2" title="Jolts S2 · this month" detail="Stronger reasoning" value={left(LIMITS.s2Monthly, status?.s2Used)} />
      <SettingsRow key="vd" title="Voice messages · today" value={left(LIMITS.voiceDaily, status?.voiceDayUsed)} />
      <SettingsRow key="vw" title="Voice messages · this week" value={left(LIMITS.voiceWeekly, status?.voiceWeekUsed)} />
    </SettingsGroup>
  );
}

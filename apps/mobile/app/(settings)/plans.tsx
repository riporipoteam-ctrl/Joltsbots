// Settings → Plans: Plus and Max, bought with Jolt coins earned by chatting daily.
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SettingsGroup, SettingsRow } from "../../components/settings/settings-group";
import { firebaseAuth } from "../../lib/jolts/firebase";
import {
  CoinsError,
  DAILY_COIN_STEP,
  PLANS,
  PLAN_LIMITS,
  PLAN_NAME,
  buyPlan,
  economy,
  type Economy,
  type PlanId,
} from "../../lib/jolts/plans";
import { useJoltsColors } from "../../lib/jolts/theme";

const coins = (n: number) => `${n.toLocaleString()} 🪙`;

export default function PlansScreen() {
  const c = useJoltsColors();
  const [eco, setEco] = useState<Economy | null>(null);
  const [busy, setBusy] = useState<PlanId | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    const uid = firebaseAuth().currentUser?.uid;
    if (!uid) return;
    void economy(uid)
      .then((e) => {
        setEco(e);
        setError(null);
      })
      .catch(() => setError("Could not load your Jolt coins."));
  }, []);
  useFocusEffect(load);

  const buy = (plan: PlanId) => {
    const uid = firebaseAuth().currentUser?.uid;
    if (!uid) return;
    setBusy(plan);
    void buyPlan(uid, plan)
      .then((next) => {
        setEco(next);
        Alert.alert("Plan unlocked", `You're now on Jolts ${PLAN_NAME[next.plan]}.`);
      })
      .catch((e) => {
        const msg = e instanceof CoinsError ? e.message : "Could not buy that plan right now.";
        Alert.alert("Plans", msg);
      })
      .finally(() => setBusy(null));
  };

  const plan = eco?.plan ?? "free";
  const limits = PLAN_LIMITS[plan];
  const unlimited = plan === "max";

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: 16, gap: 16 }}
      style={{ backgroundColor: c.bg }}
    >
      <View style={[s.hero, { backgroundColor: c.card, borderColor: c.border }]}>
        <Text style={{ color: c.muted, fontSize: 13, fontWeight: "600" }}>JOLT COINS</Text>
        <Text style={{ color: c.text, fontSize: 34, fontWeight: "800", marginTop: 2 }}>
          {eco ? coins(eco.coins) : "…"}
        </Text>
        <Text style={{ color: c.muted, fontSize: 14, marginTop: 6, lineHeight: 20 }}>
          {eco
            ? eco.rewardToday > 0
              ? `Chat with any bot today to earn ${eco.rewardToday} coins${eco.streak > 0 ? ` · streak ${eco.streak} day${eco.streak === 1 ? "" : "s"}` : ""}`
              : `Today's coins are in ✓ · streak ${eco.streak} day${eco.streak === 1 ? "" : "s"} · come back tomorrow for ${eco.rewardToday || 100}+`
            : "Loading your coins…"}
        </Text>
        <Text style={{ color: c.muted, fontSize: 13, marginTop: 4, lineHeight: 18 }}>
          Every day you come back and chat, you earn Jolt coins. Consecutive days pay +{DAILY_COIN_STEP} more.
        </Text>
      </View>

      <SettingsGroup label={eco ? `Your plan · ${PLAN_NAME[plan]}` : "Your plan"}>
        <SettingsRow
          title="Jolts S2 · this month"
          detail="Stronger reasoning"
          value={unlimited ? "Unlimited" : `${limits.s2Monthly} messages`}
        />
        <SettingsRow
          title="Voice messages"
          detail="Fish Audio voice calls"
          value={unlimited ? "Unlimited" : `${limits.voiceDaily} a day · ${limits.voiceWeekly} a week`}
        />
      </SettingsGroup>

      {PLANS.map((p) => {
        const current = plan === p.id;
        const cheap = current ? true : (eco?.coins ?? 0) >= p.cost;
        return (
          <View
            key={p.id}
            style={[
              s.card,
              { backgroundColor: c.card, borderColor: current ? c.accent : c.border },
            ]}
          >
            <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
              <Text style={{ color: c.text, fontSize: 22, fontWeight: "800" }}>{p.name}</Text>
              <Text style={{ color: c.text, fontSize: 18, fontWeight: "700" }}>{coins(p.cost)}</Text>
            </View>
            <Text style={{ color: c.muted, fontSize: 14, marginTop: 2 }}>{p.tagline}</Text>
            <View style={{ gap: 6, marginTop: 12 }}>
              {p.perks.map((perk) => (
                <Text key={perk} style={{ color: c.text, fontSize: 15, lineHeight: 21 }}>
                  ✓  {perk}
                </Text>
              ))}
            </View>
            <Pressable
              accessibilityRole="button"
              disabled={current || busy !== null}
              onPress={() => buy(p.id)}
              style={({ pressed }) => [
                s.buy,
                {
                  backgroundColor: current ? c.card : cheap ? c.accent : c.border,
                  borderWidth: current ? StyleSheet.hairlineWidth : 0,
                  borderColor: c.border,
                  opacity: pressed || (busy !== null && busy !== p.id) ? 0.6 : 1,
                  marginTop: 16,
                },
              ]}
            >
              {busy === p.id ? (
                <ActivityIndicator color={c.accentText} />
              ) : (
                <Text
                  style={{
                    color: current ? c.muted : cheap ? c.accentText : c.muted,
                    fontSize: 16,
                    fontWeight: "700",
                  }}
                >
                  {current ? "Current plan" : cheap ? `Get ${p.name}` : `Need ${(p.cost - (eco?.coins ?? 0)).toLocaleString()} more`}
                </Text>
              )}
            </Pressable>
          </View>
        );
      })}

      {error ? <Text style={{ color: c.danger, fontSize: 14 }}>{error}</Text> : null}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  hero: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, padding: 18 },
  card: { borderRadius: 18, borderWidth: 1, padding: 18 },
  buy: { borderRadius: 14, paddingVertical: 14, alignItems: "center" },
});

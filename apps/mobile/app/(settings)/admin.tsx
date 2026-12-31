// Settings → Admin: the owner's page for plans, coins, usage resets, bans and update announcements.
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { firebaseAuth } from "../../lib/jolts/firebase";
import { SettingsGroup, SettingsRow } from "../../components/settings/settings-group";
import { Field } from "../../lib/jolts/ui";
import {
  CoinsError,
  PLAN_NAME,
  adminAddCoins,
  adminResetAllUsage,
  adminResetUsage,
  adminSetBanned,
  adminSetPlan,
  currentIsAdmin,
  listUsers,
  publishAnnouncement,
  type AdminUser,
} from "../../lib/jolts/plans";
import { useJoltsColors } from "../../lib/jolts/theme";

export default function AdminScreen() {
  const c = useJoltsColors();
  const admin = currentIsAdmin();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [targetEmail, setTargetEmail] = useState("");
  const me = firebaseAuth().currentUser;
  const wanted = targetEmail.trim().toLowerCase();
  const target = wanted
    ? (users ?? []).find((u) => u.email.toLowerCase() === wanted || u.uid === targetEmail.trim())
    : (users ?? []).find((u) => u.email.toLowerCase() === (me?.email ?? "").toLowerCase());
  const grant = (key: string, work: (uid: string) => Promise<unknown>, done: string) => {
    if (!target) {
      Alert.alert("Admin", "Only your own account can be changed under the current database rules. Leave the email empty to change yourself, or paste the admin rule from ADMIN_RULES.md in Firebase to grant to others.");
      return;
    }
    act(key, () => work(target.uid), done);
  };

  const load = useCallback(() => {
    if (!admin) return;
    void listUsers()
      .then((u) => {
        setUsers(u);
        setError(null);
      })
      .catch(() => setError("Couldn't load your account. Check your connection, then tap Refresh users."));
  }, [admin]);
  useFocusEffect(load);

  if (!admin) {
    return (
      <View style={styles.denied}>
        <Text style={{ color: c.text, fontSize: 17, fontWeight: "600" }}>Admins only</Text>
        <Text style={{ color: c.muted, fontSize: 14, textAlign: "center" }}>
          This page is only for the jolts owner account.
        </Text>
      </View>
    );
  }

  const act = (key: string, work: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    void work()
      .then(() => {
        if (done) Alert.alert("Admin", done);
        load();
      })
      .catch((e) => Alert.alert("Admin", e instanceof CoinsError ? e.message : "That action failed."))
      .finally(() => setBusy(null));
  };

  const publish = () => {
    setBusy("announce");
    void publishAnnouncement(title, body)
      .then(() => {
        setTitle("");
        setBody("");
        Alert.alert("Admin", "Announcement published to every user's Notifications page.");
      })
      .catch((e) => Alert.alert("Admin", e instanceof CoinsError ? e.message : "Publishing needs the admin database rule (see ADMIN_RULES.md)."))
      .finally(() => setBusy(null));
  };

  const chip = (label: string, onPress: () => void, active = false, key?: string) => (
    <Pressable
      key={key ?? label}
      accessibilityRole="button"
      disabled={busy !== null}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        { backgroundColor: active ? c.accent : c.bg, borderColor: c.border, opacity: pressed ? 0.6 : 1 },
      ]}
    >
      <Text style={{ color: active ? c.accentText : c.text, fontSize: 13, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: 16, gap: 16 }}
      style={{ backgroundColor: c.bg }}
    >
      <SettingsGroup
        label="Announce a new update"
        footer="Published to the Notifications page on every account."
      >
        <View style={{ padding: 14, gap: 10 }}>
          <Field label="Title" value={title} onChangeText={setTitle} placeholder="jolts 1.0.43 is out" />
          <Field
            label="Message"
            value={body}
            onChangeText={setBody}
            placeholder="What's new…"
            multiline
            style={{ minHeight: 80, textAlignVertical: "top" }}
          />
          <Pressable
            accessibilityRole="button"
            disabled={busy !== null}
            onPress={publish}
            style={[styles.primary, { backgroundColor: c.accent }]}
          >
            {busy === "announce" ? (
              <ActivityIndicator color={c.accentText} />
            ) : (
              <Text style={{ color: c.accentText, fontSize: 15, fontWeight: "700" }}>Publish announcement</Text>
            )}
          </Pressable>
        </View>
      </SettingsGroup>

      <SettingsGroup
        label="Give a plan or coins"
        footer={
          target
            ? `Applies to ${target.email || target.uid}${target.uid === me?.uid ? " (you)" : ""}.`
            : "Leave the email empty to change your own account. Other accounts stay private under the current database rules — see the note below."
        }
      >
        <View style={{ padding: 14, gap: 10 }}>
          <Field
            label="Account email (empty = you)"
            value={targetEmail}
            onChangeText={setTargetEmail}
            placeholder={me?.email ?? "name@example.com"}
            autoCapitalize="none"
            keyboardType="email-address"
          />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {chip("Free", () => grant("g:free", (uid) => adminSetPlan(uid, "free"), "Set to Free."))}
            {chip("Plus", () => grant("g:plus", (uid) => adminSetPlan(uid, "plus"), "Plus granted."))}
            {chip("Max", () => grant("g:max", (uid) => adminSetPlan(uid, "max"), "Max granted."))}
            {chip("+1,000 coins", () => grant("g:c1", (uid) => adminAddCoins(uid, 1000), "+1,000 coins."))}
            {chip("+15,000 coins", () => grant("g:c15", (uid) => adminAddCoins(uid, 15000), "+15,000 coins."))}
            {chip("Reset usage", () => grant("g:r", (uid) => adminResetUsage(uid), "Usage limits reset."))}
          </View>
        </View>
      </SettingsGroup>

      <SettingsGroup label="Everyone">
        <SettingsRow
          title="Reset usage limits for everyone"
          detail="Restores S2 and voice allowances on every account"
          onPress={() =>
            act("resetAll", () => adminResetAllUsage(), "Usage limits were reset for everyone.")
          }
        />
        <SettingsRow title="Refresh users" detail="Read the list again" onPress={load} />
      </SettingsGroup>

      <SettingsGroup label={users ? `Users · ${users.length}` : "Users"}>
        {(users ?? []).map((u) => (
          <View key={u.uid} style={{ padding: 14, gap: 8 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text numberOfLines={1} style={{ color: c.text, fontSize: 16, fontWeight: "700", flex: 1 }}>
                {u.email || u.name || u.uid}{u.uid === me?.uid ? " · you" : ""}
              </Text>
              <Text style={{ color: u.banned ? c.danger : c.muted, fontSize: 13, fontWeight: "600" }}>
                {u.banned ? "BANNED" : PLAN_NAME[u.plan]}
              </Text>
            </View>
            <Text style={{ color: c.muted, fontSize: 13 }}>
              {u.coins.toLocaleString()} 🪙 · S2 {u.s2Used} · voice {u.voiceDayUsed}/d {u.voiceWeekUsed}/w · msgs {u.msgWeekUsed}/w
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {chip("Free", () => act(`plan:${u.uid}`, () => adminSetPlan(u.uid, "free")), u.plan === "free")}
              {chip("Plus", () => act(`plan:${u.uid}`, () => adminSetPlan(u.uid, "plus")), u.plan === "plus")}
              {chip("Max", () => act(`plan:${u.uid}`, () => adminSetPlan(u.uid, "max")), u.plan === "max")}
              {chip("+1,000 coins", () => act(`coins:${u.uid}`, () => adminAddCoins(u.uid, 1000)))}
              {chip("Reset usage", () => act(`reset:${u.uid}`, () => adminResetUsage(u.uid), "Usage limits reset."))}
              {u.banned
                ? chip("Unban", () => act(`ban:${u.uid}`, () => adminSetBanned(u.uid, false), "Unbanned."))
                : chip("Ban", () => act(`ban:${u.uid}`, () => adminSetBanned(u.uid, true), "Banned."))}
            </View>
          </View>
        ))}
        {users && users.length === 0 ? (
          <SettingsRow title="No accounts yet" detail="Sign-ups show up here" />
        ) : null}
        {users === null && !error ? (
          <View style={{ padding: 20, alignItems: "center" }}>
            <ActivityIndicator color={c.accent} />
          </View>
        ) : null}
      </SettingsGroup>
      {users && users.length <= 1 ? (
        <Text style={{ color: c.muted, fontSize: 13 }}>
          The database rules keep every other account private, so this page only shows and changes YOUR account — plans, coins and usage resets for yourself work here. For the full user list, grants to other emails and announcements, paste the rules from ADMIN_RULES.md into Firebase console → Realtime Database → Rules.
        </Text>
      ) : null}
      {error ? <Text style={{ color: c.danger, fontSize: 14 }}>{error}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  denied: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 8 },
  primary: { borderRadius: 12, paddingVertical: 13, alignItems: "center" },
  chip: { borderRadius: 999, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 7 },
});

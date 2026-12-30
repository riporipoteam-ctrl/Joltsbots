// Settings → Notifications: update announcements posted by the jolts owner.
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { listAnnouncements, type Announcement } from "../../lib/jolts/plans";
import { useJoltsColors } from "../../lib/jolts/theme";

export default function NotificationsScreen() {
  const c = useJoltsColors();
  const [items, setItems] = useState<Announcement[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    void listAnnouncements()
      .then((a) => {
        setItems(a);
        setError(null);
      })
      .catch(() => setError("Could not load notifications."))
      .finally(() => setRefreshing(false));
  }, []);
  useFocusEffect(load);

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: 16, gap: 14 }}
      style={{ backgroundColor: c.bg }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            load();
          }}
        />
      }
    >
      {items === null && !error ? (
        <View style={{ padding: 24, alignItems: "center" }}>
          <ActivityIndicator color={c.accent} />
        </View>
      ) : null}
      {(items ?? []).map((a) => (
        <View key={a.id} style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
          {a.title ? (
            <Text style={{ color: c.text, fontSize: 17, fontWeight: "700" }}>{a.title}</Text>
          ) : null}
          {a.body ? (
            <Text style={{ color: c.text, fontSize: 15, lineHeight: 22, marginTop: 4 }}>{a.body}</Text>
          ) : null}
          <Text style={{ color: c.muted, fontSize: 12, marginTop: 8 }}>
            {a.at ? new Date(a.at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : ""}
          </Text>
        </View>
      ))}
      {items && items.length === 0 ? (
        <View style={[styles.card, { backgroundColor: c.card, borderColor: c.border }]}>
          <Text style={{ color: c.text, fontSize: 16, fontWeight: "600" }}>No updates yet</Text>
          <Text style={{ color: c.muted, fontSize: 14, marginTop: 4 }}>
            New jolts updates and announcements show up here.
          </Text>
        </View>
      ) : null}
      {error ? <Text style={{ color: c.danger, fontSize: 14 }}>{error}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 16 },
});

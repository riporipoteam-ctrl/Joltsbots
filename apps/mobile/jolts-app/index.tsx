import { Redirect, Stack, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";
import { groqKeyConfigured } from "../lib/jolts/groq";
import { useJoltsSession } from "../lib/jolts/session";
import { type Bot, watchBots } from "../lib/jolts/store";
import { useJoltsColors } from "../lib/jolts/theme";
import { Button, Centered, Muted } from "../lib/jolts/ui";

export default function Home() {
  const c = useJoltsColors();
  const router = useRouter();
  const { user, ready } = useJoltsSession();
  const [bots, setBots] = useState<Bot[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!user) return;
    return watchBots(user.uid, setBots, () => setError("Couldn't load your bots. Check your connection."));
  }, [user]);
  if (!ready) return <Centered><ActivityIndicator /></Centered>;
  if (!user) return <Redirect href="/sign-in" />;
  return (
    <View style={{ flex: 1, padding: 16, gap: 12 }}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={() => router.push("/about")}>
              <Text style={{ color: c.accent, fontSize: 16 }}>Account</Text>
            </Pressable>
          ),
        }}
      />
      {!groqKeyConfigured() ? <Muted>This build has no AI key, so bots can't reply yet.</Muted> : null}
      {error ? <Muted>{error}</Muted> : null}
      {bots === null && !error ? <ActivityIndicator /> : null}
      <FlatList
        data={bots ?? []}
        keyExtractor={(b) => b.id}
        contentContainerStyle={{ gap: 10 }}
        ListEmptyComponent={bots ? <Muted>No bots yet. Make your first AI teammate.</Muted> : null}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => router.push({ pathname: "/chats", params: { botId: item.id } })}
            onLongPress={() => router.push({ pathname: "/bot", params: { botId: item.id } })}
            style={{ backgroundColor: c.card, borderRadius: 14, padding: 14, gap: 4 }}
          >
            <Text style={{ color: c.text, fontSize: 17, fontWeight: "600" }}>{item.name || "Untitled bot"}</Text>
            <Text style={{ color: c.muted, fontSize: 13 }} numberOfLines={2}>
              {item.instructions || "No instructions"} · {item.model}
            </Text>
          </Pressable>
        )}
      />
      <Muted>Tap a bot to chat. Long-press to edit it.</Muted>
      <Button title="New bot" onPress={() => router.push("/bot")} />
    </View>
  );
}

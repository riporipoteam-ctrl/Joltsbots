import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, FlatList, Pressable, Text, View } from "react-native";
import { useJoltsSession } from "../lib/jolts/session";
import { type Bot, type Chat, createChat, deleteChat, getBot, watchChats } from "../lib/jolts/store";
import { useJoltsColors } from "../lib/jolts/theme";
import { Button, Muted } from "../lib/jolts/ui";

export default function Chats() {
  const c = useJoltsColors();
  const router = useRouter();
  const { user } = useJoltsSession();
  const { botId } = useLocalSearchParams<{ botId: string }>();
  const [bot, setBot] = useState<Bot | null>(null);
  const [chats, setChats] = useState<Chat[]>([]);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!user || !botId) return;
    void getBot(user.uid, botId).then(setBot);
    return watchChats(user.uid, botId, setChats, () => setNote("Couldn't load chats."));
  }, [user, botId]);
  if (!user) return null;
  const open = (chatId: string) => router.push({ pathname: "/chat", params: { botId, chatId } });
  return (
    <View style={{ flex: 1, padding: 16, gap: 12 }}>
      <Stack.Screen
        options={{
          title: bot?.name || "Chats",
          headerRight: () => (
            <Pressable onPress={() => router.push({ pathname: "/bot", params: { botId } })}>
              <Text style={{ color: c.accent, fontSize: 16 }}>Edit</Text>
            </Pressable>
          ),
        }}
      />
      {note ? <Muted>{note}</Muted> : null}
      <FlatList
        data={chats}
        keyExtractor={(x) => x.id}
        contentContainerStyle={{ gap: 8 }}
        ListEmptyComponent={<Muted>No chats with this bot yet.</Muted>}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => open(item.id)}
            onLongPress={() =>
              Alert.alert("Delete this chat?", undefined, [
                { text: "Cancel", style: "cancel" },
                { text: "Delete", style: "destructive", onPress: () => void deleteChat(user.uid, item.id) },
              ])
            }
            style={{ backgroundColor: c.card, borderRadius: 12, padding: 14 }}
          >
            <Text style={{ color: c.text, fontSize: 16 }} numberOfLines={1}>{item.title || "Chat"}</Text>
            <Text style={{ color: c.muted, fontSize: 12 }}>{new Date(item.updatedAt).toLocaleString()}</Text>
          </Pressable>
        )}
      />
      <Button
        title="New chat"
        onPress={() => void createChat(user.uid, botId).then(open, () => setNote("Couldn't start a chat."))}
      />
    </View>
  );
}

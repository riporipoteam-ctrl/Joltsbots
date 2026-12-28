import { Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Alert, FlatList, KeyboardAvoidingView, Linking, Platform, Pressable, Text, TextInput, View } from "react-native";
import { useJoltsSession } from "../lib/jolts/session";
import { type Bot, type Message, appendMemory, getBot, sendMessage, watchMessages } from "../lib/jolts/store";
import { useJoltsColors } from "../lib/jolts/theme";
import { Muted } from "../lib/jolts/ui";

export default function ChatScreen() {
  const c = useJoltsColors();
  const { user } = useJoltsSession();
  const { botId, chatId } = useLocalSearchParams<{ botId: string; chatId: string }>();
  const [bot, setBot] = useState<Bot | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [partial, setPartial] = useState<string | null>(null);
  const list = useRef<FlatList<Message>>(null);
  useEffect(() => {
    if (!user || !botId || !chatId) return;
    void getBot(user.uid, botId).then(setBot);
    return watchMessages(user.uid, chatId, setMessages, () => undefined);
  }, [user, botId, chatId]);
  if (!user) return null;
  const busy = partial !== null;
  const send = async () => {
    const text = draft.trim();
    if (!text || !bot || busy) return;
    setDraft("");
    setPartial("");
    try {
      await sendMessage(user.uid, bot, chatId, text, messages, setPartial);
    } finally {
      setPartial(null);
    }
  };
  const remember = (m: Message) =>
    Alert.alert("Save to bot memory?", m.text.slice(0, 200), [
      { text: "Cancel", style: "cancel" },
      { text: "Remember", onPress: () => void appendMemory(user.uid, botId, m.text.slice(0, 500)).then(() => getBot(user.uid, botId).then(setBot)) },
    ]);
  const shown: Message[] = busy
    ? [...messages, { id: "pending", role: "assistant", text: partial || "…", createdAt: Date.now() }]
    : messages;
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
      <Stack.Screen options={{ title: bot?.name || "Chat" }} />
      <FlatList
        ref={list}
        data={shown}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: 12, gap: 8 }}
        onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
        ListEmptyComponent={<Muted>Say hi to {bot?.name || "your bot"}. Long-press a message to save it to the bot's memory.</Muted>}
        renderItem={({ item }) => {
          const mine = item.role === "user";
          return (
            <Pressable
              onLongPress={() => item.id !== "pending" && item.role !== "error" && remember(item)}
              style={{
                alignSelf: mine ? "flex-end" : "flex-start",
                maxWidth: "88%",
                backgroundColor: mine ? c.accent : c.card,
                borderRadius: 14,
                padding: 10,
                gap: 6,
              }}
            >
              <Text selectable style={{ color: item.role === "error" ? c.danger : mine ? c.accentText : c.text, fontSize: 16 }}>
                {item.text}
              </Text>
              {item.sources?.map((s) => (
                <Text key={s.url} onPress={() => void Linking.openURL(s.url)} style={{ color: c.accent, fontSize: 12 }} numberOfLines={1}>
                  ↗ {s.title}
                </Text>
              ))}
            </Pressable>
          );
        }}
      />
      <View style={{ flexDirection: "row", gap: 8, padding: 10, borderTopWidth: 1, borderColor: c.border }}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Message"
          placeholderTextColor={c.muted}
          multiline
          style={{ flex: 1, color: c.text, backgroundColor: c.card, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9, fontSize: 16, maxHeight: 120 }}
        />
        <Pressable onPress={send} disabled={busy || !draft.trim()} style={{ justifyContent: "center", paddingHorizontal: 12, opacity: busy || !draft.trim() ? 0.4 : 1 }}>
          <Text style={{ color: c.accent, fontSize: 16, fontWeight: "600" }}>Send</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

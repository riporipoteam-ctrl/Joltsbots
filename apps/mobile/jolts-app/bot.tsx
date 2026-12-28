import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, Text } from "react-native";
import { DEFAULT_MODEL, MODEL_CHOICES } from "../lib/jolts/groq";
import { useJoltsSession } from "../lib/jolts/session";
import { deleteBot, getBot, saveBot } from "../lib/jolts/store";
import { useJoltsColors } from "../lib/jolts/theme";
import { Button, Field, Muted } from "../lib/jolts/ui";

export default function BotEditor() {
  const c = useJoltsColors();
  const router = useRouter();
  const { user } = useJoltsSession();
  const { botId } = useLocalSearchParams<{ botId?: string }>();
  const [name, setName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [memory, setMemory] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!user || !botId) return;
    void getBot(user.uid, botId).then((b) => {
      if (!b) return;
      setName(b.name ?? "");
      setInstructions(b.instructions ?? "");
      setModel(b.model || DEFAULT_MODEL);
      setMemory(b.memory ?? "");
    });
  }, [user, botId]);
  if (!user) return null;
  const save = async () => {
    setBusy(true);
    try {
      await saveBot(user.uid, botId, { name: name.trim(), instructions, model, memory });
      router.back();
    } catch {
      setNote("Couldn't save. Check your connection.");
    } finally {
      setBusy(false);
    }
  };
  const remove = () =>
    Alert.alert("Delete this bot?", "Its chats and memory are deleted too.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () =>
          void deleteBot(user.uid, botId as string).then(
            () => router.dismissTo("/"),
            () => setNote("Couldn't delete. Check your connection."),
          ),
      },
    ]);
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: botId ? "Edit bot" : "New bot" }} />
      <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Research buddy" />
      <Field label="Instructions" value={instructions} onChangeText={setInstructions} multiline placeholder="How should this bot behave?" style={{ minHeight: 110, textAlignVertical: "top" }} />
      <Text style={{ color: c.muted, fontSize: 13 }}>Model</Text>
      {MODEL_CHOICES.map((m) => (
        <Pressable
          key={m.id}
          onPress={() => setModel(m.id)}
          style={{ padding: 12, borderRadius: 10, backgroundColor: c.card, borderWidth: 2, borderColor: model === m.id ? c.accent : "transparent" }}
        >
          <Text style={{ color: c.text }}>{m.label}</Text>
        </Pressable>
      ))}
      <Field label="Memory (what the bot remembers about you)" value={memory} onChangeText={setMemory} multiline style={{ minHeight: 90, textAlignVertical: "top" }} />
      {note ? <Muted>{note}</Muted> : null}
      <Button title="Save" onPress={save} busy={busy} disabled={!name.trim()} />
      {botId ? <Button kind="danger" title="Delete bot" onPress={remove} /> : null}
    </ScrollView>
  );
}

import { ScrollView, Text } from "react-native";
import { signOutJolts, useJoltsSession } from "../lib/jolts/session";
import { useJoltsColors } from "../lib/jolts/theme";
import { Button, Muted } from "../lib/jolts/ui";

const NOT_AVAILABLE = [
  "Sandbox computers and browser control",
  "MCP tools and app integrations (mail, calendar, Slack…)",
  "Voice calls",
  "Approvals, routines and pages",
  "Subscriptions and billing",
];

export default function About() {
  const c = useJoltsColors();
  const { user } = useJoltsSession();
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
      <Text style={{ color: c.text, fontSize: 17 }}>{user?.email ?? "Not signed in"}</Text>
      <Muted>This version of jolts runs with no server: your bots, chats and memory are saved in your jolts account, and replies come straight from the AI service.</Muted>
      <Text style={{ color: c.text, fontSize: 15, fontWeight: "600" }}>Not available in this version</Text>
      {NOT_AVAILABLE.map((f) => (
        <Muted key={f}>• {f}</Muted>
      ))}
      <Button kind="plain" title="Sign out" onPress={() => void signOutJolts()} />
    </ScrollView>
  );
}

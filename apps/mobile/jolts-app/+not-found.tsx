import { useRouter } from "expo-router";
import { Text } from "react-native";
import { useJoltsColors } from "../lib/jolts/theme";
import { Button, Centered, Muted } from "../lib/jolts/ui";

export default function NotAvailable() {
  const c = useJoltsColors();
  const router = useRouter();
  return (
    <Centered>
      <Text style={{ color: c.text, fontSize: 20, fontWeight: "600" }}>Not available in this version</Text>
      <Muted>This part of jolts needs a server, and this version runs without one.</Muted>
      <Button title="Back to bots" onPress={() => router.dismissTo("/")} />
    </Centered>
  );
}

import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, type TextInputProps, View } from "react-native";
import { useJoltsColors } from "./theme";

export function Button({
  title,
  onPress,
  kind = "primary",
  busy,
  disabled,
}: {
  title: string;
  onPress: () => void;
  kind?: "primary" | "plain" | "danger";
  busy?: boolean;
  disabled?: boolean;
}) {
  const c = useJoltsColors();
  const bg = kind === "primary" ? c.accent : kind === "danger" ? c.danger : c.card;
  const fg = kind === "primary" ? c.accentText : kind === "danger" ? "#fff" : c.text;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy || disabled}
      onPress={onPress}
      style={({ pressed }) => [s.button, { backgroundColor: bg, opacity: pressed || disabled ? 0.6 : 1 }]}
    >
      {busy ? <ActivityIndicator color={fg} /> : <Text style={[s.buttonText, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label: string }) {
  const c = useJoltsColors();
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: c.muted, fontSize: 13 }}>{props.label}</Text>
      <TextInput
        placeholderTextColor={c.muted}
        {...props}
        style={[s.input, { color: c.text, borderColor: c.border, backgroundColor: c.card }, props.style]}
      />
    </View>
  );
}

export function Muted({ children }: { children: ReactNode }) {
  const c = useJoltsColors();
  return <Text style={{ color: c.muted, fontSize: 14, lineHeight: 20 }}>{children}</Text>;
}

export function Centered({ children }: { children: ReactNode }) {
  return <View style={s.centered}>{children}</View>;
}

const s = StyleSheet.create({
  button: { borderRadius: 12, paddingVertical: 13, paddingHorizontal: 16, alignItems: "center" },
  buttonText: { fontSize: 16, fontWeight: "600" },
  input: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, padding: 12, fontSize: 16 },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 },
});

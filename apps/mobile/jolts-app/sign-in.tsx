import { Redirect } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Text, View } from "react-native";
import {
  authErrorText,
  resetPassword,
  signInWithEmail,
  signUpWithEmail,
  useJoltsSession,
} from "../lib/jolts/session";
import { useJoltsColors } from "../lib/jolts/theme";
import { Button, Field, Muted } from "../lib/jolts/ui";

export default function SignIn() {
  const c = useJoltsColors();
  const { user } = useJoltsSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"in" | "up">("in");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  if (user) return <Redirect href="/" />;
  const submit = async () => {
    setBusy(true);
    setNote(null);
    try {
      if (mode === "in") await signInWithEmail(email, password);
      else await signUpWithEmail(email, password);
    } catch (e) {
      setNote(authErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
      <View style={{ flex: 1, padding: 24, gap: 14, justifyContent: "center" }}>
        <Text style={{ color: c.text, fontSize: 30, fontWeight: "700" }}>jolts</Text>
        <Muted>{mode === "in" ? "Sign in to your AI teammates." : "Create your jolts account."}</Muted>
        <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" />
        {note ? <Text style={{ color: c.danger }}>{note}</Text> : null}
        <Button title={mode === "in" ? "Sign in" : "Create account"} onPress={submit} busy={busy} disabled={!email || !password} />
        <Button kind="plain" title={mode === "in" ? "New here? Create an account" : "Have an account? Sign in"} onPress={() => setMode(mode === "in" ? "up" : "in")} />
        {mode === "in" ? (
          <Button
            kind="plain"
            title="Forgot password"
            disabled={!email}
            onPress={() =>
              resetPassword(email).then(
                () => setNote("Password reset email sent."),
                (e) => setNote(authErrorText(e)),
              )
            }
          />
        ) : null}
      </View>
    </KeyboardAvoidingView>
  );
}

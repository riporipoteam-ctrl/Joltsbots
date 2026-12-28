import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { completeMobileStartup, markMobileStartupMounted } from "../lib/platform/startup";
import { JoltsSessionProvider, useJoltsSession } from "../lib/jolts/session";
import { useJoltsColors } from "../lib/jolts/theme";

// jolts (Firebase + Groq, no server). The original server-backed screens in app/ are not routed.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);

function Screens() {
  const c = useJoltsColors();
  const { ready } = useJoltsSession();
  useEffect(() => {
    markMobileStartupMounted();
    if (!ready) return;
    completeMobileStartup();
    void SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);
  return (
    <>
      <StatusBar style={c.dark ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: c.bg },
          headerTintColor: c.text,
          contentStyle: { backgroundColor: c.bg },
        }}
      >
        <Stack.Screen name="index" options={{ title: "jolts" }} />
        <Stack.Screen name="sign-in" options={{ title: "Sign in", headerBackVisible: false }} />
        <Stack.Screen name="bot" options={{ title: "Bot" }} />
        <Stack.Screen name="chats" options={{ title: "Chats" }} />
        <Stack.Screen name="chat" options={{ title: "Chat" }} />
        <Stack.Screen name="about" options={{ title: "Account" }} />
        <Stack.Screen name="+not-found" options={{ title: "Not available" }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <JoltsSessionProvider>
      <Screens />
    </JoltsSessionProvider>
  );
}

import { useColorScheme } from "react-native";

export function useJoltsColors() {
  const dark = useColorScheme() === "dark";
  return {
    dark,
    bg: dark ? "#0b0b0f" : "#ffffff",
    card: dark ? "#1a1a21" : "#f2f2f6",
    text: dark ? "#f5f5f7" : "#111114",
    muted: dark ? "#9a9aa5" : "#6b6b76",
    border: dark ? "#2a2a33" : "#dcdce3",
    accent: "#f5b400",
    accentText: "#111114",
    danger: "#e5484d",
  };
}

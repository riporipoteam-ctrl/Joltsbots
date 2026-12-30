// jolts models are built in: no keys to paste, nothing to disconnect, no other providers.
import { ScrollView } from "react-native";
import { SettingsGroup, SettingsRow } from "../../components/settings/settings-group";

export function JoltsLockedModels() {
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: 16, gap: 16 }}>
      <SettingsGroup footer="jolts models are built in and managed by jolts. They can't be changed, disconnected or replaced, and other providers can't be added.">
        <SettingsRow key="s1" title="Jolts S1" detail="Default · fast · live web search · sees pictures" value="Included" />
        <SettingsRow key="s2" title="Jolts S2" detail="Stronger reasoning · 20 free messages a month" value="Included" />
      </SettingsGroup>
    </ScrollView>
  );
}

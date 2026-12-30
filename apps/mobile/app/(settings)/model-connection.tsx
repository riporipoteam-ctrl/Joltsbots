import { JoltsLockedModels } from "../../lib/jolts/locked-models";

// jolts: built-in models only (no keys, no disconnect, no other providers).
export default function ModelConnection() {
  return <JoltsLockedModels />;
}

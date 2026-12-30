// jolts serves in-app updates as static files (raw.githubusercontent.com), which cannot send the
// `expo-protocol-version` response header. Without it expo-updates refuses every manifest
// ("legacyManifestInstantiationInvalid"), so installed apps never update. Treat a missing header
// as protocol 0 (the static-manifest protocol) in the native iOS + Android code before building.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";

const roots = ["node_modules/.pnpm", "apps/mobile/node_modules"];
const targets = [];
for (const root of roots) {
  if (!existsSync(root)) continue;
  for (const d of readdirSync(root)) {
    if (!d.startsWith("expo-updates@") && d !== "expo-updates") continue;
    const pkg = d === "expo-updates" ? path.join(root, d) : path.join(root, d, "node_modules/expo-updates");
    targets.push(pkg);
  }
}
let patched = 0;
const edit = (file, from, to) => {
  if (!existsSync(file)) return;
  const src = readFileSync(file, "utf8");
  if (src.includes(to)) { patched++; return; }
  if (!src.includes(from)) throw new Error(`pattern not found in ${file}`);
  writeFileSync(file, src.replace(from, to));
  patched++;
  console.log("patched", file);
};
for (const pkg of new Set(targets)) {
  edit(
    path.join(pkg, "ios/EXUpdates/AppLoader/ResponseHeaderData.swift"),
    "lazy var protocolVersion: Int? = {\n    self.protocolVersionRaw.let { it in\n      Int(it)\n    }\n  }()",
    "lazy var protocolVersion: Int? = {\n    Int(self.protocolVersionRaw ?? \"0\") ?? 0\n  }()",
  );
  edit(
    path.join(pkg, "android/src/main/java/expo/modules/updates/manifest/ResponseHeaderData.kt"),
    "val protocolVersion = protocolVersionRaw?.let { Integer.valueOf(it) }",
    "val protocolVersion: Int? = protocolVersionRaw?.let { Integer.valueOf(it) } ?: 0",
  );
}
if (!patched) throw new Error("expo-updates native sources not found");
console.log(`expo-updates patched (${patched} files)`);

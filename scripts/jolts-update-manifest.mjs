// Turns `expo export` output into static Expo Updates manifests, one per platform:
// <out>/<platform>/manifest.json plus every file it points at, served from raw.githubusercontent.com.
import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [dist, out, runtimeVersion] = process.argv.slice(2);
const base = `https://raw.githubusercontent.com/${process.env.GITHUB_REPOSITORY ?? "riporipoteam-ctrl/Joltsbots"}/jolts-updates`;
const meta = JSON.parse(readFileSync(path.join(dist, "metadata.json"), "utf8"));
const mime = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", ttf: "font/ttf", otf: "font/otf", json: "application/json", mp3: "audio/mpeg", wav: "audio/wav" };

for (const [platform, files] of Object.entries(meta.fileMetadata)) {
  const dir = path.join(out, platform);
  mkdirSync(path.join(dir, "files"), { recursive: true });
  const entry = (rel, ext, contentType) => {
    const bytes = readFileSync(path.join(dist, rel));
    const hash = createHash("sha256").update(bytes).digest("base64url");
    const key = createHash("md5").update(bytes).digest("hex");
    const name = `${key}${ext ? `.${ext}` : ""}`;
    copyFileSync(path.join(dist, rel), path.join(dir, "files", name));
    return { hash, key, contentType, fileExtension: ext ? `.${ext}` : undefined, url: `${base}/${platform}/files/${name}` };
  };
  const launchAsset = entry(files.bundle, "bundle", "application/javascript");
  const assets = files.assets.map((a) => entry(a.path, a.ext, mime[a.ext] ?? "application/octet-stream"));
  const manifest = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    runtimeVersion,
    launchAsset,
    assets,
    metadata: {},
    extra: {},
  };
  const json = JSON.stringify(manifest);
  writeFileSync(path.join(dir, "manifest.json"), json);
  console.log(`${platform}: ${assets.length} assets, bundle ${launchAsset.key}`);
}

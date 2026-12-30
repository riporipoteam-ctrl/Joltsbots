const path = require("node:path");
const { getSentryExpoConfig } = require("@sentry/react-native/metro");
const { resolveTypeScriptSource } = require("./metro-resolver");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");
const config = getSentryExpoConfig(projectRoot);
// Translation catalogs are `.po` files that Lingui compiles as they load; every other file goes
// through Sentry's transformer as before.
process.env.RAKAZO_UPSTREAM_BABEL_TRANSFORMER = config.transformer.babelTransformerPath;
config.transformer.babelTransformerPath = require.resolve("./metro-transformer");
config.transformer.getTransformOptions = async () => ({
  transform: {
    experimentalImportSupport: false,
    inlineRequires: true,
  },
});
config.resolver.sourceExts = [...config.resolver.sourceExts, "po"];

// Keep Metro's file watcher and haste map out of non-mobile monorepo folders so edits or builds
// in sibling apps do not slow startup or trigger spurious reloads.
const escapedRoot = workspaceRoot.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ignoredWorkspaceDirs = [
  "apps/(?:api|chrome|cli|desktop|exact|web|worker|www)",
  "packages/(?:adapter-kit|adapters|auth|db|memory|page-kit|testkit)",
  "(?:infra|docs|examples)",
];
const nonMobileBlockList = new RegExp(
  `^${escapedRoot}[\\\\/](?:${ignoredWorkspaceDirs.join("|")})(?:[\\\\/].*)?$`,
);
const existingBlockList = config.resolver.blockList;
config.resolver.blockList = Array.isArray(existingBlockList)
  ? [...existingBlockList, nonMobileBlockList]
  : existingBlockList
    ? [existingBlockList, nonMobileBlockList]
    : [nonMobileBlockList];

const defaultResolveRequest = config.resolver.resolveRequest;
const pinned = new Set(["react", "react/jsx-runtime", "react/jsx-dev-runtime", "react-native"]);
const resolvedFromApp = new Map();

function resolveFromApp(moduleName) {
  if (resolvedFromApp.has(moduleName)) return resolvedFromApp.get(moduleName);
  try {
    const filePath = require.resolve(moduleName, { paths: [projectRoot] });
    resolvedFromApp.set(moduleName, filePath);
    return filePath;
  } catch {
    resolvedFromApp.set(moduleName, null);
    return null;
  }
}

// The web build has no Keychain: expo-secure-store ships an empty web module, so the same
// API is served by a localStorage-backed stand-in there (lib/web/secure-store-web.ts).
const secureStoreWeb = path.join(projectRoot, "lib", "web", "secure-store-web.ts");

// On the web, react-native is served by react-native-web; pinning the native
// react-native there leaks its BatchedBridge/NativeModules into the browser.
const reactNativeWeb = (() => {
  try {
    return require.resolve("react-native-web/dist/index.js", { paths: [projectRoot] });
  } catch {
    return resolveFromApp("react-native-web");
  }
})();

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform === "web") {
    if (moduleName === "expo-secure-store") {
      return { type: "sourceFile", filePath: secureStoreWeb };
    }
    if (moduleName === "react-native" && reactNativeWeb) {
      return { type: "sourceFile", filePath: reactNativeWeb };
    }
  }
  if (
    pinned.has(moduleName) ||
    (platform !== "web" && moduleName.startsWith("react-native/"))
  ) {
    const filePath = resolveFromApp(moduleName);
    if (filePath) return { type: "sourceFile", filePath };
  }
  if (defaultResolveRequest) {
    return resolveTypeScriptSource(context, moduleName, platform, defaultResolveRequest);
  }
  return resolveTypeScriptSource(context, moduleName, platform, context.resolveRequest);
};

module.exports = config;

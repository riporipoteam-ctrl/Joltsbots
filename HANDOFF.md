# jolts — handoff (updated 2026-12-30, version 1.0.41)

## 0. Latest state (read first)

**Why "nothing got fixed" on the phone:** in-app updates never applied. expo-updates (SDK 58) refuses any
manifest response without an `expo-protocol-version` header (`Update.swift`: `legacyManifestInstantiationInvalid`),
and raw.githubusercontent.com / GitHub Pages can't send headers. Every update check failed, so phones kept running
the JS embedded in the ipa they installed (the user's phone: 1.0.36 embedded).

**Fix (1.0.41):** `scripts/jolts-patch-expo-updates.mjs` patches expo-updates' native code (iOS
`ResponseHeaderData.swift`, Android `ResponseHeaderData.kt`) so a missing header means protocol 0. It runs in
`jolts-v3-ios.yml`, `jolts-v3-ios-intel.yml`, `jolts-v3-android.yml` before prebuild. This is a native change:
**the user must install the 1.0.41 ipa once**; after that, JS changes pushed to `jolts-firebase` arrive in-app
(update workflow → `jolts-updates` branch → `ios/manifest.json`, runtime `jolts-3`). Settings → Usage shows
"jolts <JS version> · <update id> · runtime …" plus the last update-check result (tap to check).
Bump `JOLTS_JS_VERSION` in `lib/jolts/self-update.ts` together with app.json `version`.
Bump `JOLTS_RUNTIME` in app.config.ts only when native code changes (then a new ipa is required).

**Replies:** `lib/jolts/groq.ts` now falls back across Groq models **and Google Gemini** (repo secret
`GEMINI_API_KEY`, the one the `main` branch uses; packed as `EXPO_PUBLIC_GEMINI_KEY_X` in update/web bundles,
plain `EXPO_PUBLIC_GEMINI_API_KEY` in native builds). Users only ever see Jolts S1/S2. Messages with pictures go to
Gemini first, then Groq qwen vision. Long answers continue up to 6 parts. No raw error codes are shown.

**Voice calls:** the "Thinking… forever" bug was the call id: the client sends `call:<callId>:<nonce>` and the
adapter took `"call"` as the id, so the call screen never matched the reply. Now uses `callIdFromClientNonce`.
Fish Audio key secret `FISH_AUDIO_API_KEY` is set (CI logs show it present).

**Bots:** create_bot only runs when the user's latest message asks for a new bot (regex `ASKS_FOR_BOT`), and
is idempotent by name. New `[[ask_bot {"name","message"}]]` lets a bot message another bot and show its answer.
**Artifacts:** html code blocks (and named code files) in replies are saved as files (RTDB `users/<uid>/files`)
and shown as file cards that open in the in-app preview; `artifacts/get|list|listSpace|remove` implemented.
**Settings:** model/provider screens replaced by a locked "built in" view; App icon (Rakazo alternates) removed.

Not done / blocked (see final report): Google sign-in (needs owner to enable Google provider in Firebase console
and create OAuth client IDs; the Rakazo social sign-in path is server-based), Apple sign-in (paid Apple Developer
account), GitHub/Gmail integrations (need an OAuth app client ID from the owner), new spaces, per-bot computers.
Adapter tests (`server.test.ts`) were not re-run in 1.0.41 (no local install); CI builds don't run tests.

**CI for bb01a5e (1.0.41), 2026-12-30:** iOS xcode-27 run 52772908895 succeeded and published
release jolts-v3-ios/jolts.ipa (16:13 CET; Info.plist 1.0.41; Expo.plist updates enabled, runtime jolts-3).
Intel duplicate 52772908911 cancelled. Android 52772908987 succeeded, so jolts-v3-android/jolts.apk is published.
Update run 52772909120 succeeded: ios/manifest.json on jolts-updates points at the 1.0.41 bundle (hash verified).
Website was exported into jolts-updates/web, but **GitHub Pages is not enabled** (404). Owner: Settings → Pages →
Deploy from branch → `jolts-updates` / root → URL https://riporipoteam-ctrl.github.io/Joltsbots/web/

Next steps: (1) user installs the 1.0.41 ipa, then checks Settings → Usage → App version for the update status;
(2) enable Pages; (3) Google sign-in: enable the Google provider in Firebase console (ripoai-dff5d → Authentication →
Sign-in method) and create iOS/Web OAuth client IDs, then wire Firebase signInWithPopup (web) / ID-token sign-in
(native) into authRoute; (4) GitHub integration: owner creates a GitHub OAuth App with device flow enabled and gives
its client ID; (5) spaces/create is still "not available"; (6) re-run server.test.ts after pnpm install.

## (older notes from 2026-12-29 below)

Read this first. It says where everything is, what works, what's broken, and what to do next, in order.

## 1. Where things are

| Thing | Where |
|---|---|
| Repo | `riporipoteam-ctrl/Joltsbots` |
| **Current app (use this)** | branch **`jolts-firebase`** (head `cb568ee` + this file) |
| App code | `apps/mobile/` (Expo / React Native, based on Rakazo, Apache-2.0) |
| Original Rakazo screens (what users see) | `apps/mobile/app/` (expo-router) |
| Serverless layer (Firebase + Groq) | `apps/mobile/lib/jolts/` |
| The one interception point | `apps/mobile/lib/jolts/server.ts` — every Rakazo API call to `https://jolts.local` is answered on-device here. Routed from `apps/mobile/lib/server-headers.ts` and `session-request.ts`. |
| Groq client | `apps/mobile/lib/jolts/groq.ts` |
| Firebase client / data | `apps/mobile/lib/jolts/firebase.ts`, `store.ts`, `session.tsx` |
| Adapter tests | `apps/mobile/lib/jolts/server.test.ts` (3/3 pass, Firebase + Groq mocked) |
| iOS CI | `.github/workflows/jolts-v3-ios.yml` (runner `xcode-27`) and `jolts-v3-ios-intel.yml` (macos-15-intel, Xcode 26.3 + `scripts/jolts-patch-xcode26.py`). Both run on push to `jolts-firebase` and publish to release **`jolts-v3-ios`** (`jolts.ipa`, ad-hoc signed). If both succeed, the later one overwrites — cancel the loser. |
| Android CI | `.github/workflows/jolts-v3-android.yml` — **never run yet**. ubuntu-latest, Java 17, `expo prebuild` + Gradle `assembleRelease`, signing key generated in-job, publishes `jolts.apk` to release `jolts-v3-android`. |
| Firebase project | `ripoai-dff5d`, RTDB `https://ripoai-dff5d-default-rtdb.firebaseio.com`, data under `jolts/` (`jolts/jolts`, `chats`, `messages`, `users`). Rules file: `firebase/database.rules.jolts.json` on `main` — only the owner can deploy rules in the Firebase console. |
| Secrets | GitHub repo secret `GROQ_API_KEY` → injected at build as `EXPO_PUBLIC_GROQ_API_KEY`. **Never commit keys.** The Groq key was pasted in a chat once — rotate it at console.groq.com and update the secret. |

Other branches (don't touch unless asked): `main` (separate native Swift iOS 2.0.2, Firebase-only), `rakazo` / `rakazo-27` (old server-backed Rakazo, release `jolts-v2-ios`), `ios`, `kimi-redesign`, `freebuff/*`.

Note: no commits exist after `cb568ee` on any branch as of this writing. If another AI changed the app, its work was not pushed to this repo.

## 2. State of the app (what's proven)

Proven: CI built the ipa; it installs and runs on iPhone; Firebase sign-in works; bots save to Firebase; Groq replies and web search do appear in chat (user screenshots).

Broken / missing (from user's screenshots, 2026-12-29):
- Groq **429 rate limits** show as "The AI service is rate limiting. Try again shortly." often. Free Groq tier limits are per-key, shared by every user.
- Reactions, attachments, groups, side threads, computer/browser, integrations, bot sharing, devices → "This isn't available in jolts yet."
- Main bot is not created automatically after sign-up; no onboarding greeting.
- Bots can't create other bots.
- Voice call uses phone (system) TTS voices.
- Model names still show Groq/OpenAI/Qwen names.

## 3. What the user wants (the full list) and how to do each

Rules from the user: $0, **no card/PayPal anywhere**, no own PC, keep usage lean, user-visible text says "jolts" (never Rakazo), truthful final report split into done+proven / done unproven / not done / blocked.

Do them in this order (cheap + high-value first):

1. **Rename models** (in `lib/jolts/groq.ts` + model list in `server.ts`): hide "Groq" everywhere.
   - `openai/gpt-oss-20b` (+ `tools:[{"type":"browser_search"}]`) → **Jolts S1**, the **default** for new bots.
   - `qwen/qwen3.8-27b` → **Jolts S2**, free users **20 messages/month**.
   - Keep provider IDs internal; only display names change.
2. **Stop the crashes**: in `groq.ts`, on 429/5xx retry with backoff (honor `retry-after`), then fall back S2→S1 (or another Groq model) before showing an error. Show a friendly message, never a raw error.
3. **Usage limits** (stored in RTDB under `jolts/users/<uid>/usage/{daily,weekly,monthly}` with period keys): S2 20/month; voice 50/day and 150/week; show remaining counts in **Settings**. Note: client-side counters can be bypassed — real enforcement needs a server or Cloud Function (Cloud Functions need the Blaze plan = card → not allowed). Say so in the report.
   - "Paid after" for free users: **no payments possible** under the no-card/no-PayPal rule. Just show "limit reached, resets on …".
4. **Main bot on sign-up**: in `server.ts` sign-up handler, create a default bot ("jolts", model S1) and post a first assistant message that greets the user and walks through every feature. Make it idempotent (check before creating).
5. **Bots create bots**: give the model a tool (function calling) `create_bot {name, instructions, model}` handled in `server.ts` by the same code path as the New Bot screen.
6. **Reactions** (the "Could not update reaction" popup): store in `jolts/messages/<chat>/<msg>/reactions/<uid>`; implement the reaction endpoint in `server.ts` instead of "not available".
7. **Attachments / image viewing**: images as base64 to a Groq vision model, or store small files in RTDB (Firebase Storage needs Blaze → card, not allowed).
8. **Bot avatar animation** (eyes turning / looking): avatar component lives in `apps/mobile/components/` (search for the bot avatar used in chat header). Use `react-native-reanimated` (already in Rakazo) — eye offset following scroll/typing, blink loop.
9. **Voice with Fish Audio voices**: needs a Fish Audio API key from the user (fish.audio → API keys; check that the free tier needs no card). Add it as repo secret `FISH_AUDIO_API_KEY` → `EXPO_PUBLIC_FISH_AUDIO_API_KEY`. Replace system TTS in the voice-call screen with Fish Audio TTS. Apply the 50/day, 150/week limit. Warning: an `EXPO_PUBLIC_` key is extractable from the app.
10. **Self-updating app (no re-downloads)**: `expo-updates` is currently disabled (`updates.enabled: false` in `apps/mobile/app.json`). Free route without EAS: host update bundles on **GitHub Pages** following the Expo Updates custom-server protocol (static manifest + assets), a workflow that runs `npx expo export` on push and publishes to Pages, and set `updates.url` + `runtimeVersion`. JS/UI changes then arrive in-app; native changes still need a new ipa. Caveat: App Store rules allow JS updates; ad-hoc installs also need the device's UDID in the provisioning profile.
11. **Integrations (GitHub, Gmail, …)**: each needs its own OAuth app (GitHub OAuth App is free; Google OAuth needs a consent screen and, for Gmail scopes, Google verification). Without a server the client secret would ship in the app — use PKCE / device-flow where the provider allows it (GitHub device flow works without a secret). Do GitHub first.
12. **Per-bot computers and browsers**: not possible for $0 without a card. Hugging Face Docker Spaces need HF PRO (paid). GitHub Actions can't serve app users (ToS). Options: GitHub Codespaces (free 60 h/month, for the owner only; `.devcontainer` on branch `rakazo`), or keep it "not available". Report as blocked.
13. **Website**: Rakazo's web app is in this same monorepo (look under `apps/` for the web app). Point it at the same `lib/jolts` adapter (or share it as a package), build static, host on GitHub Pages or Firebase Hosting (Spark plan, free, no card).
14. **Android**: commit is done; push and watch `jolts-v3-android.yml`, fix until `jolts.apk` is in release `jolts-v3-android`.

## 4. How to build / ship

```bash
git clone https://github.com/riporipoteam-ctrl/Joltsbots && cd Joltsbots && git checkout jolts-firebase
pnpm install
cd apps/mobile && npx tsc --noEmit && npx vitest run lib/jolts   # or the repo's test runner
git push origin jolts-firebase   # triggers both iOS workflows (and Android)
```
- Watch the runs in Actions; cancel the slower duplicate iOS run once one is green.
- Download: https://github.com/riporipoteam-ctrl/Joltsbots/releases/download/jolts-v3-ios/jolts.ipa
- `workflow_dispatch` only works for workflows on `main`; on this branch, push to trigger.
- The `xcode-27` runner sometimes queues for a while; the intel one sometimes never starts — just re-run.

## 5. Final report format (required by the user)
done + proven / done but unproven / not done / blocked — no fake progress.

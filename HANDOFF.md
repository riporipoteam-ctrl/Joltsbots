# jolts — HANDOFF (written 2027-01-01 22:35 CET / 21:35 UTC, app version 1.0.53)

This replaces the 2026-12-30 (1.0.41) handoff. It is written to be the source of truth for the next person/AI picking this up: what was shipped, what is actually proven, what is still broken, and exactly how to finish each thing.

---

## 0. State right now (read this first)

| Thing | Value |
|---|---|
| Repo | `riporipoteam-ctrl/Joltsbots` |
| Branch | **`jolts-firebase`** (this is the live app) |
| HEAD | `36d499c` (adds only `check53.txt` diag); the 1.0.53 code is **`65e6b18`** ("jolts 1.0.53: pages work, one complete html per reply, continue until finished") |
| JS version | `JOLTS_JS_VERSION = "1.0.53"` in `apps/mobile/lib/jolts/self-update.ts` |
| In-app update | published to branch `jolts-updates` → `ios/manifest.json` createdAt **2027-01-01T20:30:30Z**, runtime `jolts-3` |
| iOS IPA | release `jolts-v3-ios` → `jolts.ipa` rebuilt **2027-01-01T21:14:21Z** (28.3 MB) — https://github.com/riporipoteam-ctrl/Joltsbots/releases/download/jolts-v3-ios/jolts.ipa |
| Android APK | release `jolts-v3-android` → `jolts.apk` rebuilt **2027-01-01T20:46:09Z** (80.7 MB) |
| Web | GitHub Pages on branch `jolts-updates`, `web/` → https://riporipoteam-ctrl.github.io/Joltsbots/web/ (Rakazo web exported with the jolts adapter) |
| Admin account | `ripoteam6000@gmail.com` (changed 3 times this week; final value is this one — commit `66853de`) |
| User's phone | iPhone, installed the 1.0.53 in-app update; **reports: "still trash, nothing finished, nothing done properly from all my prompts"** |

**Honest bottom line for whoever takes over:** 1.0.42 → 1.0.53 were shipped as ~12 quick single-fix releases in about 30 hours, all applied by hand through GitHub (no Worker), **none of them ever opened on a real phone** (no device was connected: `device.list` was empty the whole time, `station.list` empty, no sandbox). Every "fixed" below is code + CI build only unless marked **user-confirmed**. The user keeps saying things are still broken; treat every "done" as unverified until you see it on the phone.

The old handoff (2026-12-30, 1.0.41) content is kept at the end under §8 for the parts that still apply: repo layout, Firebase project, secret names, workflow names, the 1.0.41 native expo-updates patch, and the original 14-item wish list with per-item how-to.

---

## 1. What was done, version by version (1.0.42 → 1.0.53)

**User-confirmed working:** Fish Audio speech + hearing + voice picker + Jarvis voice (1.0.46–1.0.48): the user wrote at 1.0.47 "okay voices are fixed he responds" after live tests showed all 8 Fish voices return 200 audio on `s2.1-pro-free` and Groq Whisper transcribes a Fish clip. Nothing else since 1.0.41 has been confirmed by the user.

| Ver | Commit | What was changed (code) | Evidence |
|---|---|---|---|
| 1.0.42 | `f370e77` | S2 + vision were 429 because Qwen asks 2000 max tokens while the free Groq key allows 1000 tokens/min → set to 800. Voice settings only offer Fish (not "This device"). GitHub Pages enabled for the website. | diag log only, no device |
| 1.0.43 | — | Website white screen: web was loading the phone's React Native + a text-scaling patch crashed on load → fixed. Bot settings toggles now persist (daily check-ins, cross-space, manage other bots, voice, thinking, reply mode). **Settings → Plans** page: Jolt coins balance, Plus 1,000 and Max 15,000 coins, coins earned by returning/chatting daily. **Settings → Admin** (admin email only): user list, give Free/Plus/Max, add coins, reset usage (user or all), ban/unban, post announcements. **Settings → Notifications** shows announcements. Stricter "creative dev" system brief for S1/S2 (Three.js, GSAP, Lenis). | code only |
| 1.0.44 | — | Voice page never set its ready flag on builds with Jolts voice → pickers stayed disabled/hidden (fixed later fully in 1.0.46). Added speech-to-text for calls: mic clip → Groq Whisper, Gemini as backup; bot replies and speaks it back. Admin row shows for the admin email. | code only |
| 1.0.45 | — | Website crash on load from the notifications API on web → fixed. Groq free rate-limit after a big reply: waits, falls back across more models, keeps partial answers. Websites no longer dump raw HTML into chat (file card only; follow-ups edit the saved file). Unblocked the GitHub secret scanner false positive ("Notion token") that rejected the update push. | code only |
| 1.0.46 | `03c207a` | Voice page ready flag fix (picker shows again). Admin email → `ripoteam6@gmail.com` (superseded). | code only |
| 1.0.47 | `189ae16` | Fish Audio switched to the free model `s2.1-pro-free` (the paid one returned 402 "Insufficient API credit" so the bot could not speak at all). All 8 voices tested live = 200 with ~40 KB mp3; Whisper transcribes a Fish clip. | **user-confirmed** ("voices are fixed he responds") |
| 1.0.48 | `0fc2ad96` | Top Fish Audio Jarvis voice (38k+ uses) became the default and first in the picker. | code only |
| 1.0.49 | — | Bot-to-bot: message handled in code — a bubble from Jolts appears inside the recipient bot's chat, the recipient bot answers with its own persona there, the reply is shown in the sender's chat; `[[ask_bot {"name","message"}]]`; fake "Jarvis → Jolts: I am Iron Man" lines blocked. Replies continue up to 12 parts. Every signed-in account stored (`jolts/users`), Admin "Give a plan or coins" box. | code only; **user said bots still don't show it (msg 640)** |
| 1.0.50 | — | Bots answer again when a model is rate-limited; bot-to-bot messages sent straight away; replies not stuck mid-code. | code only |
| 1.0.51 | — | Admin works for your own account (self grant Free/Plus/Max, coins, reset) without the blocked list read. Cross-account list is blocked by the live Firebase RTDB rules → `ADMIN_RULES.md` written for the owner to paste in the Firebase console. | code only; cross-account **blocked** |
| 1.0.52 | `b4eb77e0` (+`196ea434` cleanup) | **Real web search**: `lib/jolts/search.ts` fetches Bing/DuckDuckGo/Wikipedia, the model answers from fetched results and cites only returned links; says "couldn't find a reliable answer" when results are off-topic. No "Sources:" / URLs read aloud in voice calls. Voice **barge-in** (talk over the bot → its speech stops, your words are the next turn). | code only |
| 1.0.53 | `65e6b18` (+`36d499c` adds `check53.txt` only) | **Pages now work**: `server.ts` implements the pages RPCs (`pages/list` ~L1782, `pages/get` ~L1793, `pages/pin`, `pages/rename`, `pages/remove`, `pages/setVisibility`, `pages/chatPins` ~L1828) — the Pages screen was calling endpoints that did not exist. **Preview CSP** `components/media/sandboxed-html-preview.tsx` now allows internet loads (Three.js/GSAP/Unsplash fonts etc. were blocked). **One html per site**: `saveCodeFiles` → `joinHtmlPiece` (L900) + `upsertPage` (L917) stitch a continued piece back into the same page instead of `website-2.html`; `lib/pages/pages.ts` pageDocument. **Continue until finished**: `groq.ts` L219 `CONTINUE_PROMPT`, loop `for part < 18` (L234) continues on `finish === "length"`, unclosed code fence, **or unclosed `<html>`**; stops at part 17 or 90,000 chars. | code only; **user after updating: still broken** |

Files touched across these: `apps/mobile/lib/jolts/{server.ts, groq.ts, fish.ts, transcribe.ts, search.ts, plans.ts, usage.ts, usage-rows.tsx, self-update.ts, locked-models.tsx, store.ts}`, `apps/mobile/lib/pages/pages.ts`, `apps/mobile/components/media/sandboxed-html-preview.tsx`, `apps/mobile/app/(settings)/*`, workflows under `.github/workflows/` (`jolts-v3-ios.yml`, `jolts-v3-ios-intel.yml`, `jolts-v3-android.yml`, the in-app update workflow), `ADMIN_RULES.md`, and repo-root diag dumps (`check53.txt`, others) that should be deleted.

**Testing status:** `apps/mobile/lib/jolts/server.test.ts` (adapter tests, mocked Firebase+Groq) has NOT been re-run since 1.0.41 — no local `pnpm install` was ever done; CI only builds, it does not run tests. No E2E test on device/simulator for anything in this table.

---

## 2. What the user asked for — status board (from all prompts)

Legend: ✅ done & acknowledged by user · 🟡 code shipped, NOT proven on device · 🔴 not done / user says still broken · ⛔ blocked on something only the owner can do.

| # | Ask (prompt date) | Status | Notes / where |
|---|---|---|---|
| 1 | Voice call wired, bot hears and speaks (Dec 31) | ✅ | 1.0.47 `fish.ts` `s2.1-pro-free` + `transcribe.ts` (Whisper); user confirmed |
| 2 | Choose a voice in Voice settings | ✅/🟡 | 1.0.46 ready-flag fix; 8 voices |
| 3 | Best/most popular Jarvis voice (Dec 31) | 🟡 1.0.48 | top Fish Jarvis voice is default + first |
| 4 | Free Fish model ("S3 Pro free") not paid | ✅ | actual free model in use is `s2.1-pro-free` (S3 Pro was not the one that is free on this key) |
| 5 | Voice limits: 50 calls/day, 150/week for free | 🟡 | `usage.ts`; never checked on device |
| 6 | Voice-call barge-in — interrupt the AI while it talks (like ChatGPT Live) (Dec 31) | 🟡 1.0.52 | code shipped, never tested on phone |
| 7 | In a voice call, AI can make bots and chat with them | 🔴 | not implemented |
| 8 | Bots answer again / no crashes, share free key across models, fall back | 🟡 | 1.0.45/1.0.50 retry+fallback; Gemini backup key has **zero credits** and never worked; Groq free tier is shared by all users → 429s remain likely |
| 9 | All models can see images / files users upload | 🔴/🟡 | vision path exists (Gemini first then Groq qwen vision), was capped to 800 tokens in 1.0.42; user has repeatedly said it can't view images; no device test |
| 10 | AIs stop mid-code / long messages — must continue to the end | 🔴 | 1.0.49 12 parts → 1.0.53 18 parts + unclosed html/fence detection (see `groq.ts` L219–267). **User says after 1.0.53 it still doesn't continue.** Root cause almost certainly the Groq free-tier limit: qwen 1000 tokens/min, max_tokens 800 → every long file is cut, the next continuation call hits 429 within the same minute. See §3 item A for how to actually fix |
| 11 | Bots create multiple duplicate bots | 🟡 | only runs `create_bot` when the message matches `ASKS_FOR_BOT`, idempotent by name (1.0.49) — verify |
| 12 | Bot-to-bot: messages visible in the recipient bot's chat, real exchange, no fake lines | 🔴 | 1.0.49/1.0.50 claim it; user says (msg 634, 640) still no real message / still doesn't work. Needs debugging in `server.ts` `ask_bot` path |
| 13 | Group chats | 🔴 | Rakazo groups endpoints answer "not available in jolts yet" |
| 14 | New spaces | 🔴 | `spaces/create` still "not available" |
| 15 | Artifacts/pages: build websites, preview, open them, edit later | 🔴 | 1.0.53 added `pages/*` RPCs + CSP fix + one-html stitching; user says pages still dead. Pages screen was never opened on a device |
| 16 | Pages screen + a proper button for it | 🔴/🟡 | same as 15 |
| 17 | "Have it fully finish the code instead of giving two htmls" (Jan 1) | 🔴 | 1.0.53 stitched continuation into one page; still reported not working |
| 18 | Better websites: GPT-6.3-Astra-like 3D/3D-motion sites, best design | 🔴 | only a stricter prompt brief (1.0.43); the free Groq models cannot reliably produce that, and output is cut by TPM. See §3 item A |
| 19 | Admin page for `ripoteam6000@gmail.com`: list all users, give Plus/Max, add coins, reset usage for one/all, ban, announce in Notifications | 🔴/⛔ | self-actions work (1.0.51); **cross-account needs the owner to paste `ADMIN_RULES.md` into Firebase console → Realtime Database → Rules → Publish** (rules currently deny reading other accounts). Then the Admin list & email grants start working. Without that it is impossible from app code |
| 20 | Plans page (Settings → Plans, Plus 1000 / Max 15000 Jolt coins, earn coins daily, same UI as rest of app) | 🟡 | 1.0.43 `plans.ts`; unverified |
| 21 | Bot settings don't save / flip off | 🟡 | 1.0.43 persistence; verify |
| 22 | Website with all app features (Rakazo web) | 🟡 | live at gh-pages `/web/`; crash fixed 1.0.43/1.0.45; feature parity is **not** there — pages/buttons inside the web app still hit stubs |
| 23 | Integrations / plugins — add ones that need no API keys (GitHub, Gmail, etc.) | 🔴 | never done. Needs OAuth app client IDs for GitHub/Gmail (owner) or genuinely keyless services |
| 24 | Sign in / sign up: "Continue with Google" | ⛔ | needs Firebase console → Authentication → Sign-in method → enable Google + create iOS/Web OAuth client IDs, then wire `signInWithPopup` (web) / ID-token sign-in (native) into `authRoute` |
| 25 | "Continue with Apple" | ⛔ | needs a paid Apple Developer account ($99/yr) — violates the $0 / no-card rule. Not possible |
| 26 | Remove custom server button and other Rakazo-only buttons | 🔴/🟡 | partially done earlier; several Rakazo buttons remain |
| 27 | App icon = jolts blue guy (not Rakazo) | 🟡 | iOS icon set to the jolts bolt PNG (`3a90599`); the 8 photos the user attached were bug screenshots, not the icon — ask for the exact blue-guy image if the bolt is not what they meant |
| 28 | Lock model/provider settings (users can't change API key/provider/add models) | 🟡 | "built in" locked view + `locked-models.tsx` (from 1.0.41); verify no Rakazo provider screens remain reachable |
| 29 | Remove OpenAI / Qwen logos in the type bar / model picker | 🔴/🟡 | not verified; look in `apps/mobile/components/` model chips |
| 30 | Status words "Thinking… / Searching… / Crafting… / flux reccing…" | 🔴 | never added |
| 31 | Weekly usage bar in Settings | 🟡 | `usage-rows.tsx` + `usage.ts`; verify |
| 32 | Bot avatar animations — head/eyes move left-right/up-down | 🔴 | never implemented. Avatar lives in `apps/mobile/components/`; use `react-native-reanimated` (already in Rakazo) |
| 33 | Bots get their own computers/browsers | ⛔ | not possible at $0 without a card (HF Docker Spaces need PRO; GitHub Actions can't serve users). Keep "not available" and say why |
| 34 | Auto-updates (in-app, no re-download) | ✅/🟡 | native patch from 1.0.41 + `jolts-updates` bundle; user IS receiving updates (they updated to 1.0.53) |
| 35 | Android APK | 🟡 | release `jolts-v3-android` rebuilt 2027-01-01T20:46Z; never installed/tested |
| 36 | Search actually works, cites real links, no made-up apps | 🟡 1.0.52 | `lib/jolts/search.ts`; verified only in a diag script |

---

## 3. What needs to be finished, and HOW (ordered)

### A. "AI stops mid-code / doesn't continue" — the biggest visible failure. Do this first.
**Why it still fails:** Groq's free tier (`GROQ_API_KEY`) allows ~1000 tokens/min for Qwen (S2) and the app asks 800 max_tokens per call. A 3D site (Three.js) is way more than 800 tokens. The first piece ends with `finish_reason: "length"` → the continuation call fires within the same minute → **429** → the fallback (other Groq model / Gemini) either is limited too or the Gemini key has 0 credits → the reply ends part-way. The 18-part loop in `groq.ts` (L219–267) only works when calls succeed.
**How to finish:**
1. In `groq.ts` around the continuation loop (L219–270): when a call returns 429/`Retry-After`, **sleep and retry the same part** (do not return; do not fall to a different model mid-document), e.g. read `retry-after` or wait 20–60 s, up to N retries; add a small progress callback so the chat shows "writing part 3 of …".
2. Set `max_tokens` so a piece fits under the TPM budget (≈ 400–500 for S2) and make the loop go as many parts as needed (not 18, or 90k chars cap is fine). Save the partial page after each part so a reload doesn't lose work (`saveCodeFiles` / `upsertPage` already exist).
3. Cheapest real fix: a Groq paid dev tier or a **second free Groq key** (rotate into repo secret) or a Gemini key with real quota (the currently packed `EXPO_PUBLIC_GEMINI_KEY_X` has zero credits). Model list is in `groq.ts` (S1 = `openai/gpt-oss-20b`, S2 = qwen).
4. Test: on the phone, ask for a single-file Three.js page bigger than ~1500 lines, watch it reach `</html>` and the page file list show one file (`pages/get`).

### B. Pages still dead (after 1.0.53)
1. Confirm the user's build: Settings → Usage must read `jolts 1.0.53 · <id> · runtime jolts-3`. If it says `built-in`, the phone is still on the IPA's embedded bundle → install the new IPA (21:14Z build) once.
2. In `server.ts`, read the `pages/list|get|pin|rename|remove|setVisibility|chatPins` cases (L1782–1830) and check the **response shape** the Pages screen (`apps/mobile/app/artifacts.tsx` / `apps/mobile/app/artifact.tsx`) expects. A mismatch (field names, array vs `{pages: […]}`) makes the screen render empty even when the endpoint exists. Grep the screen's call (`orpc` / `jolts.local/…`) and mirror its contract.
3. Same for `pageDocument` in `apps/mobile/lib/pages/pages.ts` (L229) and preview: `sandboxed-html-preview.tsx` now injects a CSP allowing https; check the WebView actually loads with `baseUrl: "about:blank"` and `originWhitelist`.
4. Add a test: `server.test.ts` case for `pages/list` and for `saveCodeFiles` stitching two `<html>` halves into one page.

### C. Bot-to-bot is still fake/broken (user msg 634, 640)
1. Find the `ask_bot` handling in `server.ts` (search `ask_bot`, `ASKS_FOR_BOT`, `create_bot`). It must: write the incoming message into the **recipient bot's thread** in RTDB (`jolts/chats/<chat>/messages`, so the recipient chat screen shows a bubble), run the recipient bot's reply there, and also surface the reply in the sender chat.
2. Check RTDB structure the chat screen reads: `apps/mobile/lib/jolts/store.ts` + `server.ts` `threads/get|messages|send`. A field-name mismatch = bubbles never appear.
3. Verify with a real flow: "Ask Jarvis to make a plan for …" → open Jarvis's chat → bubble from Jolts there, Jarvis's reply there and mirrored back.

### D. Admin cross-account (user is angry about it)
Owner action (cannot be coded around): Firebase console → project `ripoai-dff5d` → Realtime Database → Rules → paste the block from `ADMIN_RULES.md` → Publish. Then: log in as `ripoteam6000@gmail.com` → Settings → Admin → list should fill from `jolts/users`; grant by email, reset-all, ban, announcement. If the user refuses to touch rules, alternative: switch the admin list to a per-email lookup only (already works for own account). Say plainly it's a rules block, not app code.

### E. What the app still stubs out (each is a real sub-project in `server.ts`)
The on-device shim `apps/mobile/lib/jolts/server.ts` answers the Rakazo API. Anything not implemented returns the contract's empty value or "not available in jolts yet". Known still-stubbed: reactions, attachments beyond images, **groups**, side threads, computer/browser, integrations, bot sharing, devices, **spaces/create**. Do them in this order: reactions → groups → spaces/create → attachments → side threads → integrations (then computer/browser stays unavailable).

### F. Integrations / plugins without API keys
Nothing was added. Free/keyless options to connect: web search (already), Wikipedia, weather (open-meteo, no key), RSS/news, URL reader/fetch. Real GitHub/Gmail need OAuth client IDs (owner) — GitHub device flow works with only a public client ID and no secret; Gmail needs Google OAuth consent screen. Don't invent keys.

### G. Google sign-in (never done)
Firebase console → Authentication → Sign-in method → enable **Google**; create Web + iOS OAuth client IDs; wire into the sign-in/sign-up screens ("Continue with Google") — web `signInWithPopup`, native ID-token flow. Apple: requires paid Apple Developer → blocked by the $0 rule; say so.

### H. Polish the user keeps repeating
- Status labels in the chat: Thinking… / Searching… / Crafting… / building website… (composer + message header in `apps/mobile/components/`).
- Avatar animation (head/eyes follow, blink) with `react-native-reanimated`.
- Remove OpenAI/Qwen logos in model picker / type bar; keep names Jolts S1 / S2 only.
- Weekly usage bar in Settings (extend `usage-rows.tsx`; data already in `usage.ts`).
- Remove remaining Rakazo buttons/links (anything pointing to rakazo.com / custom server).
- App icon: confirm which image the user wants (blue guy) and re-generate icon set.

### I. Voice call extras (user asked 634)
- Barge-in is coded (1.0.52) — test on the phone; if the mic doesn't stop TTS, check the audio session in the call screen and `transcribe.ts`.
- "AI can make bots and chat with them during a call": not built. Add `create_bot` + `ask_bot` to the voice tool loop (same handlers as text) and speak the result.

### J. Housekeeping before anything else
- Delete repo-root diag dumps (`check53.txt`, any `diag*.txt`) from `jolts-firebase`.
- Re-run `pnpm install` + `npx tsc --noEmit` + `npx vitest run lib/jolts` (or the repo's runner) locally/CI; CI currently only builds.
- Bump rule on every release: `app.json` version **and** `JOLTS_JS_VERSION` in `self-update.ts` together; `JOLTS_RUNTIME` in `app.config.ts` only for native changes (then a new IPA install is required).

---

## 4. How to build / ship / verify (unchanged mechanics)

- Push to `jolts-firebase` → triggers `jolts-v3-ios.yml` (xcode-27), `jolts-v3-ios-intel.yml` (macos-15-intel backup), `jolts-v3-android.yml`, and the in-app update workflow (exports JS → branch `jolts-updates` → `ios/manifest.json` + `web/`). Cancel the slower duplicate iOS run once one is green.
- `workflow_dispatch` only works for workflows on `main`; on this branch, push to trigger.
- After a push: check `jolts-updates` `ios/manifest.json` `createdAt` is newer than your commit; then reopen the app (or Settings → Usage → tap check). The user's phone only updates in-app from 1.0.41+ installs (native expo-updates header patch, see §8).
- Downloads: IPA https://github.com/riporipoteam-ctrl/Joltsbots/releases/download/jolts-v3-ios/jolts.ipa · APK https://github.com/riporipoteam-ctrl/Joltsbots/releases/download/jolts-v3-android/jolts.apk · Web https://riporipoteam-ctrl.github.io/Joltsbots/web/
- No device/station/sandbox was available to the assistant in this whole period: verification was by reading code + CI logs + GitHub Actions diag runs. If a device is ever connected (`device.list`), do the device tests before claiming anything.
- All changes 1.0.42–1.0.53 were applied by hand through GitHub MCP / API (the user explicitly forbids Workers: "DO NOT USE WORKERS YOU TELL IT YOURSELF").

---

## 5. Hard constraints (from the user, still in force)

- $0 budget, no credit card, no PayPal → no paid plans, no Firebase Blaze, no Apple Developer, no paid Fish.
- Never paste keys/secrets in chat or code (repo secrets only: `GROQ_API_KEY`, `FISH_AUDIO_API_KEY`, `GEMINI_API_KEY`; packed as `EXPO_PUBLIC_*` in builds).
- User-facing text says "jolts" never "Rakazo"; model names are only Jolts S1 / S2.
- Report honestly: done+proven / done unproven / not done / blocked — never call something fixed without device proof.
- Do not use Workers — the user wants the Router doing it directly.

---

## 6. Quick diagnosis of "I updated and it's still trash"

1. **Check what build the phone really runs:** Settings → Usage → top line `jolts <JS> · <updateId> · runtime <runtime> · <time>` + last update check result. If it does not say 1.0.53 → the update didn't apply (relaunch twice, or install the IPA from 21:14Z).
2. If it does say 1.0.53, the remaining failures are the unbuilt/broken items in §2/§3 — they are real gaps, not a botched update: long-code continuation (A), pages screen contract (B), bot-to-bot (C), admin cross-account rules (D), groups/spaces/animations/status words/plugins (E–H), voice-call bot creation (I).
3. Every one of those was shipped as "code + build" only and never exercised on a device — that is why they look "not done".

---

## 7. What the user was told in chat, per version (for context)

- 1.0.42 → 1.0.48: fixed voice path (frozen ready flag), heard via Whisper, Fish free model works, Jarvis voice default; website live; Plans/Admin/Notifications/settings-save landed across 1.0.43–1.0.45 but the phone didn't get them until GitHub unblocked the update push.
- 1.0.49/1.0.50 → bot-to-bot implemented, 12-part continuation, admin row + grant box; user: bots still not responding / bot-to-bot still broken.
- 1.0.51 → admin self-actions; cross-account blocked by Firebase rules (ADMIN_RULES.md).
- 1.0.52 → real search, no Sources read aloud, voice barge-in; user: pages still dead, still stops mid-code.
- 1.0.53 → pages RPCs, CSP for preview, one html per site, 18-part + unclosed-html continuation; **user after installing: "still trash, nothing finished from any of my prompts"**.

---

## 8. Older notes that still apply (from the 1.0.41 handoff, 2026-12-30)

**Where things are**
| Thing | Where |
|---|---|
| Repo / live branch | `riporipoteam-ctrl/Joltsbots`, branch **`jolts-firebase`** |
| App code | `apps/mobile/` (Expo / React Native, based on Rakazo, Apache-2.0) |
| Screens users see | `apps/mobile/app/` (expo-router) |
| On-device serverless layer | `apps/mobile/lib/jolts/` |
| Interception point | `apps/mobile/lib/jolts/server.ts` — every Rakazo API call to `https://jolts.local` is answered on-device here (routed from `lib/server-headers.ts`, `session-request.ts`) |
| Groq/Gemini client | `apps/mobile/lib/jolts/groq.ts` |
| Firebase client/data | `apps/mobile/lib/jolts/firebase.ts`, `store.ts`, `session.tsx` |
| Adapter tests | `apps/mobile/lib/jolts/server.test.ts` (mocked; weren't re-run since 1.0.41) |
| iOS CI | `.github/workflows/jolts-v3-ios.yml` (xcode-27) + `jolts-v3-ios-intel.yml` → release `jolts-v3-ios` / `jolts.ipa` |
| Android CI | `.github/workflows/jolts-v3-android.yml` → release `jolts-v3-android` / `jolts.apk` |
| Firebase project | `ripoai-dff5d`, RTDB `https://ripoai-dff5d-default-rtdb.firebaseio.com`, data under `jolts/` (`jolts/jolts`, `chats`, `messages`, `users`); rules file `firebase/database.rules.jolts.json` on `main` (owner-only deploy; the live rules currently block cross-user reads → see ADMIN_RULES.md) |
| Secrets | `GROQ_API_KEY`, `FISH_AUDIO_API_KEY`, `GEMINI_API_KEY` (repo secrets → `EXPO_PUBLIC_*` at build). Never commit keys. Rotate the Groq key if it was ever pasted in chat. |

**The 1.0.41 native update patch (still the reason in-app updates work at all):** expo-updates SDK 58 rejects manifests without `expo-protocol-version`. `scripts/jolts-patch-expo-updates.mjs` patches iOS `ResponseHeaderData.swift` and Android `ResponseHeaderData.kt` so a missing header means protocol 0; it runs in the iOS/Android workflows before prebuild. This is native → the phone needed one 1.0.41+ IPA install; then JS updates come through `jolts-updates`. Settings → Usage shows the update status.

**Other branches (don't touch):** `main` (native Swift iOS 2.0.2), `rakazo` / `rakazo-27` (old server-backed), `ios`, `kimi-redesign`, `freebuff/*`.

**Original wish list from 2026-12-29 that predates this file** (still the reference for how to do the bigger items): 1 rename models (Jolts S1 default `openai/gpt-oss-20b` + browser_search; S2 `qwen/...` 20/mo free), 2 retry/fallback on 429/5xx, 3 usage limits stored in RTDB `jolts/users/<uid>/usage/{daily,weekly,monthly}` (client counters can be bypassed — real enforcement needs a server; Cloud Functions need Blaze = card, not allowed), 4 main bot on sign-up + greeting, 5 bots create bots, 6 reactions, 7 attachments/images, 8 bot avatar animation, 9 Fish Audio voices + voice limits, 10 self-updating app (done via jolts-updates), 11 integrations (GitHub device flow first), 12 per-bot computers/browsers (blocked $0), 13 website, 14 Android.

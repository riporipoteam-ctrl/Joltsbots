# jolts for iOS

Native SwiftUI app (iOS 17+) that runs fully on Firebase. No app server is needed.

- **Accounts:** Firebase Auth (email + password) in project `ripoai-dff5d`.
- **Data:** Firebase Realtime Database under `jolts/`, one private tree per user id (profile, jolts, chats, messages, invite index).
- **AI replies:** every user gets replies from the app's own Gemini API key. The key is built into the app from the GitHub Actions secret `GEMINI_API_KEY` — users do not enter a key.
- **Look:** dark-first deep-space background, aurora glows and glass cards. On iOS 26+ the floating controls and the native tab bar use Apple's Liquid Glass; older iOS and Reduce Transparency fall back to solid surfaces. Reduce Motion turns springs off.

## What's in 2.0

- **Splash, log in, sign up.** Sign up takes an optional invite code. The account, its main jolt (Chief of Staff), a Researcher and their chats are created on the spot.
- **Team tab.** Roster of glass cards with the avatar, live status ring (idle / working / done / blocked), tier badge, last message, pin, search, group chats, and "add a jolt" from templates.
- **Chat.** 1:1 and group chats stored in Firebase. Glass bubbles, typing dots, and a footer on each reply showing the model that answered and the effort level used.
- **Effort slider.** Low / Medium / High / Max right in the composer, with a one-line explanation of what each level costs. Each jolt also has a default effort in Details. Max is S2-only and costs 2 credits per message; if it is not available the message runs at High and the chat says so.
- **S1 and S2.** Every jolt runs on S1 (Gemini Hydrogen, free) or S2 (Gemini Helium, invite/credit tier). The Plan tab has credits, a daily reward (+5), unlock S2 for 7 days with 25 credits, your invite code with a share link, and the S1 vs S2 limits table.
- **Invites.** A friend enters your code on the sign-up form. The reward (+7 days of S2 and +10 credits) is queued under your own `inviteRewards` node and collected the next time the app opens.
- **Jolt detail.** Details (name, role, personality, instructions, model tier, default effort, pin), Library and Computer tabs.
- **You tab.** Account summary, edit name, an honest list of what needs the jolts server, sign out.

## The Gemini client

The old client stopped at the first 503 "high demand" answer. The 2.0 client:

1. asks `/v1beta/models` which models the key can call (cached for the session);
2. builds an announced chain: S1 `gemini-3.8-flash → gemini-4-hydrogen → gemini-2.5-flash → gemini-2.5-flash-lite`; S2 `gemini-helium → gemini-4-hydrogen → gemini-3.8-flash → gemini-2.5-flash → gemini-2.5-flash-lite`;
3. retries each model up to 3 times on 429/5xx with backoff, drops a model that returns 404, retries without `thinkingConfig` if a model rejects it, and moves to the next model when one stays busy;
4. sends `thinkingConfig.thinkingBudget` and larger output room by effort (Low 0 / 900, Medium 1024 / 2500, High 4096 / 6000, Max 8192 / 10000);
5. reports the model that actually answered under each reply, and if every model is busy the chat says which ones were tried and why.

## One-time Firebase setup (2 minutes, in your Firebase console)

Auth (email/password) is already enabled and works. Check the database rules:

1. **Realtime Database rules.** Open Firebase console → Realtime Database → Rules, and add the `jolts` block from [`firebase/database.rules.jolts.json`](../firebase/database.rules.jolts.json) inside your existing `"rules": { ... }`. It adds `inviteCodes` (readable by signed-in users, create-once) and `inviteRewards` (the inviter can read, any signed-in user can queue a reward). The app works without it, but then invite rewards cannot be collected.

## The Gemini key

The owner's key comes from one GitHub secret:

1. In the GitHub repo, open **Settings → Secrets and variables → Actions → New repository secret**.
2. Name it `GEMINI_API_KEY` and paste a key from https://aistudio.google.com/apikey.
3. Run the **iOS** workflow again. The build writes the key into the app before compiling.

If the secret is missing, the app still logs in and stores chats, and a chat shows "AI replies are not available right now."

**Security note:** a key that ships inside a public app can be extracted from the binary, and every user spends the owner's Gemini quota. Keep the key limited to the free tier and watch its usage in Google AI Studio. To rotate the key, change the secret and rebuild.

## Honest limits of this iPhone build

- **No server-side agents.** There is no browser, computer, routine scheduler, connector OAuth, sandbox or approval queue in this app. Chat replies come straight from Gemini and cannot open web pages or run code. The Computer and Library tabs label this as coming later instead of faking it, and the You tab lists the rest.
- **Credits and S2 live in the Firestore-free Realtime Database on the device you use.** Someone editing the database by hand could change them; this is a client-only economy, not a billing system.
- **Invite rewards** need the rules above. If they are not deployed the code is stored but no reward is delivered.
- **No remote push.** Alerts would need a paid Apple Developer account. None are sent.
- **No photo avatars yet.** Characters, colours, accessories and "Surprise me" work; uploading a photo is labelled coming later.

## Install the unsigned `.ipa` (no paid account)

Download `jolts.ipa` from the **iOS** workflow run's artifact (`jolts-ios`) or from the GitHub Release `ios-v2.0.0`. The `.ipa` isn't signed. A sideloading tool signs it on your device:

### AltStore or SideStore (free Apple ID)
1. Install AltStore (https://altstore.io) or SideStore (https://sidestore.io) using their own setup guides.
2. On the iPhone, open the `.ipa` with AltStore or SideStore. Sign in with a free Apple ID when asked.
3. Go to **Settings → General → VPN & Device Management** and trust your Apple ID's developer profile.
4. Apps signed with a free Apple ID expire after 7 days. AltStore or SideStore must refresh them before then.

### TrollStore (only on supported iOS versions)
Check https://ios.cfw.guide/installing-trollstore for your version, then open `jolts.ipa` in TrollStore and tap **Install**.

## Build it yourself

You need a Mac with Xcode 16 or later and XcodeGen:

```sh
brew install xcodegen
cd ios
xcodegen generate
open Jolts.xcodeproj
```

Xcode fetches Firebase Auth and Firebase Database from the Swift Package Manager on first build. To build the unsigned `.ipa`, run the **iOS** GitHub workflow; it archives, ad-hoc signs and uploads `jolts.ipa` as an artifact.

`ios/Jolts/Core/Secrets.swift` in the repository holds an empty key. The workflow replaces it with the `GEMINI_API_KEY` secret at build time. Do not commit a real key to the repo.

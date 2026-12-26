# jolts for iOS

Native SwiftUI app (iOS 17+) that runs fully on Firebase. No app server is needed:

- **Accounts:** Firebase Auth (email + password) in project `ripoai-dff5d`.
- **Data:** Firebase Realtime Database under `jolts/`, one private tree per user id (profile, jolts, chats, messages).
- **AI replies:** every user gets replies from the app's own Gemini API key. The key is built into the app from the GitHub Actions secret `GEMINI_API_KEY` — users do not enter a key.
- **Look:** follows the device. A light phone shows the light UI, a dark phone shows the dark UI. No theme setting. On iOS 26+ the floating controls use Apple's Liquid Glass; older iOS and Reduce Transparency fall back to solid surfaces.

## What's in the app

- **Straight to log in:** no intro, no onboarding, no settings tab. Log in or sign up, and your main jolt (Chief of Staff) plus a Researcher and their chats are created for you.
- **Team:** your jolts with their own avatars, previews of the last message, group chats, add a jolt from templates (Researcher, Inbox Manager, Site Builder, Meeting Recap), delete a jolt or a group chat. The account menu (top left) holds sign out.
- **Chat:** 1:1 and group chats stored in Firebase. Messages you send get a real reply from the jolt, written by Gemini using that jolt's name, role, personality and instructions. Group chats can address everyone or one jolt.
- **Jolts:** edit name, role and instructions, and change the avatar (12 characters, colours, accents, accessories, Surprise me).

## One-time Firebase setup (2 minutes, in your Firebase console)

Auth (email/password) is already enabled and works. One check:

1. **Realtime Database rules.** Open Firebase console → Realtime Database → Rules, and add the `jolts` block from [`firebase/database.rules.jolts.json`](../firebase/database.rules.jolts.json) inside your existing `"rules": { ... }`. This makes each user's tree readable and writable only by that user. The app works with the current open rules too, but then anyone could read the `jolts/` tree.

## The Gemini key

The owner's key comes from one GitHub secret:

1. In the GitHub repo, open **Settings → Secrets and variables → Actions → New repository secret**.
2. Name it `GEMINI_API_KEY` and paste a key from https://aistudio.google.com/apikey.
3. Run the **iOS** workflow again. The build writes the key into the app before compiling.

If the secret is missing, the app still logs in and stores chats, and a chat shows "AI replies are not available right now."

**Security note:** a key that ships inside a public app can be extracted from the binary, and every user spends the owner's Gemini quota. Keep the key limited to the free tier and watch its usage in Google AI Studio. To rotate the key, change the secret and rebuild.

## Honest limits

- **No server-side agents.** There is no browser, computer, routine scheduler, connector OAuth or sandbox, so those features are not in this app. Chat replies come straight from Gemini and can't open web pages or run code. A jolt says so when asked.
- **No remote push.** Alerts would need a paid Apple Developer account. None are sent.
- **No in-app payments or S1/S2 credits.** Everything here is free tier.

## Install the unsigned `.ipa` (no paid account)

Download `jolts.ipa` from the **iOS** workflow run's artifact (`jolts-ios`) or from the GitHub Release. The `.ipa` isn't signed. A sideloading tool signs it on your device:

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

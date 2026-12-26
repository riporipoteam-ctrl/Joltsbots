# jolts for iOS

Native SwiftUI app (iOS 17+) that runs fully on Firebase. No app server is needed:

- **Accounts:** Firebase Auth (email + password, password reset by email) in project `ripoai-dff5d`.
- **Data:** Firebase Realtime Database under `jolts/`, one private tree per user id (profile, jolts, chats, messages).
- **AI replies:** the app calls the Gemini API straight from the phone with your own free API key from Google AI Studio. The key is stored in the iPhone Keychain and sent only to Google.
- **Look:** light by default. The app follows the device appearance automatically (light phone → light UI, dark phone → dark UI) and you can override it in Settings → Appearance. On iOS 26+ the floating controls use Apple's Liquid Glass; older iOS and Reduce Transparency fall back to solid surfaces.

## What's in the app

- **Straight to log in:** no intro, no onboarding. Log in or sign up, and your main jolt (Chief of Staff) plus a Researcher and their chats are created for you.
- **Team:** your jolts with their own avatars, previews of the last message, group chats, add a jolt from templates (Researcher, Inbox Manager, Site Builder, Meeting Recap), delete a jolt or a group chat.
- **Chat:** 1:1 and group chats stored in Firebase. Messages you send get a real reply from the jolt, written by Gemini using that jolt's name, role, personality and instructions. Group chats can address everyone or one jolt.
- **Jolts:** edit name, role and instructions, and change the avatar (12 characters, colours, accents, accessories, Surprise me).
- **Settings:** appearance (System / Light / Dark), Gemini API key, sign out.

## One-time Firebase setup (2 minutes, in your Firebase console)

Auth (email/password) is already enabled and works. Two checks:

1. **Realtime Database rules.** Open Firebase console → Realtime Database → Rules, and add the `jolts` block from [`firebase/database.rules.jolts.json`](../firebase/database.rules.jolts.json) inside your existing `"rules": { ... }`. This makes each user's tree readable and writable only by that user. The app works with the current open rules too, but then anyone could read the `jolts/` tree.
2. **Gemini API key.** In the app: Settings → AI replies → get a free key at https://aistudio.google.com/apikey and paste it. Without a key the app still logs in and shows your chats; it tells you that replies need a key.

No card is needed for Firebase Auth, the Realtime Database or a free Gemini key.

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

The app contains no secret keys. The Firebase config values are public client settings, protected by Firebase Auth and database rules.

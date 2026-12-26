# jolts for iOS

Native SwiftUI app (iOS 17+) for the same jolts backend and accounts as the website. On iOS 26 and later it uses Apple's native Liquid Glass (`glassEffect`, `GlassEffectContainer`, interactive glass controls, the system tab bar, toolbars and sheets) on floating chrome only. On iOS 17–18, or with **Reduce Transparency** on, the same chrome uses `.ultraThinMaterial` or solid surfaces. **Reduce Motion** turns the spring animations and status pulses off.

## What's in the app

- **Server address:** defaults to `https://riponoob-jolts.hf.space`. You can change it on the login screen (server icon) or in Settings.
- **Log in, sign up, forgot password, onboarding:** onboarding creates your main jolt plus one or two specialists from starter templates.
- **Roster:** each jolt's avatar, name, tier and live status, grouped as needs you, working, finished or idle. Pending approval cards sit on top.
- **1:1 and group chats:** handoff lines, task progress strips, and which model answered (including fallbacks). In a group chat you choose who to address.
- **Effort slider (Low / Medium / High / Max):** shows each level's credit cost from the server. Max is locked unless you're on S2.
- **Approval cards:** Allow once, Always allow or Deny, with a live expiry countdown.
- **Jolt detail:**
  - **Details:** default effort, instructions, skills and connectors, tasks (swipe to cancel) and routines.
  - **Library:** files the jolt made, previewed in-app with Quick Look.
  - **Computer:** a live view of the jolt's own server-side Chromium over `/ws/browser`. Take-over is real: tap the frame to click, type text or 2FA codes, press Enter, scroll, go to a URL, then hand the browser back. Logins stay in that jolt's own browser profile.
- **Store:** browse skills by category or search them, and see their permissions before installing. Skills install for one jolt or for **everybody**. Connectors show their scopes. After install, Google connectors open OAuth in Safari, token connectors take a token in a secure field, and browser connectors point you to the jolt's Computer.
- **Routines:** create routines, pause or resume them, run one now, delete them, and see run history with failures.
- **S1 / S2:** your plan status, today's usage, credit balance and history, the daily reward, redeeming credits for S2 days, your invite link (shared with the share sheet), and an S1 vs S2 limits table.
- **Avatar picker:** 12 original characters plus colour, accent and accessory. You can also regenerate an avatar or upload a photo with `PhotosPicker` (resized on the device, then uploaded to the jolt's files).
- **Offline:** chats, tasks, jolts and approvals are cached on disk as JSON per account. Messages you write offline are queued and sent in order when you reconnect. Your session token is stored in the Keychain.
- **Voice:** tap the system keyboard's microphone to dictate into the composer.

## Honest limits

- **No remote push.** Apple Push Notifications need a paid Apple Developer account, which this build doesn't use. The app checks `/api/notifications` every few seconds while it's open, and in iOS background-refresh windows when iOS grants them. It shows **local** notifications for approvals and for finished or blocked tasks. iOS decides when background refresh runs, so alerts can be late or skipped.
- **Server-dependent features:** the live Computer view works only if the server has a browser runtime (`browserReady`). Chat replies work only if the server has model provider keys. The app shows the server's own errors and doesn't fake responses.
- **Not on iOS yet:** the in-app code editor with live preview, memory editing, the audit log, the admin panel, data export and account deletion. Use the website for these.

## Install the unsigned `.ipa` (no paid account)

Download `jolts.ipa` from the **iOS** workflow run's artifact (`jolts-ios`) or from the `ios-v1.0.0` GitHub Release. The `.ipa` isn't signed. A sideloading tool signs it on your device:

### AltStore or SideStore (free Apple ID)
1. Install AltStore (https://altstore.io) or SideStore (https://sidestore.io) using their own setup guides. AltStore needs AltServer on a Mac or PC on the same network. SideStore needs a one-time pairing file.
2. On the iPhone, open the `.ipa` with AltStore or SideStore (Share → AltStore, or **My Apps → +**). Sign in with a free Apple ID when asked.
3. Go to **Settings → General → VPN & Device Management** and trust your Apple ID's developer profile.
4. **Apps signed with a free Apple ID expire after 7 days.** AltStore or SideStore must refresh them before then. A free Apple ID also allows at most 3 sideloaded apps at a time.

### TrollStore (only on supported iOS versions)
TrollStore installs apps permanently, with no 7-day expiry, but only on the iOS versions its exploit supports. It doesn't work on current iOS releases, including iOS 26. Check https://ios.cfw.guide/installing-trollstore for your exact version. If it's supported, open `jolts.ipa` in TrollStore and tap **Install**.

There's no App Store or TestFlight build, because both need a paid developer account.

## Build it yourself

You need a Mac with Xcode 26 (for Liquid Glass; Xcode 15 or later builds the fallback-only version) and XcodeGen:

```sh
brew install xcodegen
cd ios
xcodegen generate
open Jolts.xcodeproj        # run on a simulator, or on your device with your free Apple ID as the team
```

To build an unsigned `.ipa` (this is what CI does in `.github/workflows/ios.yml`):

```sh
xcodebuild -project Jolts.xcodeproj -scheme Jolts -configuration Release -sdk iphoneos \
  -destination 'generic/platform=iOS' -archivePath build/jolts.xcarchive archive \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY=""
mkdir -p Payload && cp -R build/jolts.xcarchive/Products/Applications/jolts.app Payload/ && zip -qry jolts.ipa Payload
```

CI also starts a real local jolts server on the macOS runner and seeds a test account. It then runs the Debug build in the iOS Simulator and saves screenshots to the artifact under `screenshots/`. The server has no model keys, so chat replies in those screenshots show the server's honest "no provider" state.

The app contains no API keys or secrets. Everything sensitive stays on the server.

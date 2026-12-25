# Build "jolts" — a public AI agent teammates product

You are building a complete, real, public product called **jolts**. One bot is a **jolt**; a user's team is their jolts. Anyone can sign up and create their own jolts. This is in the same category as Grok Bot / ChatGPT dots / Muse: AI teammates you message like coworkers, hand real work to, and who keep working across tools and websites in parallel, only coming back when they need your approval. Build an original product inspired by that category — do not copy any competitor's name, branding, assets, or proprietary UI wholesale.

Deliver three real surfaces, not mockups:
1. **Website** — public landing page + signed-in web app.
2. **iOS app** — deliverable as an `.ipa`, using native Apple Liquid Glass (see below).
3. **Android app** — deliverable as a signed `.apk`.

## Hard constraints (never break these)

- **No card, no PayPal, anywhere.** No signup, trial, verification, hosting, model access, app distribution, or subscription step may require a card or PayPal. If a service you want to use requires one at any step, do not use it; find a verified no-card alternative or label that route dead in your report.
- **Never promise unlimited anything.** Free hosting, free models, and free browser/computer time all have real caps. Verify every limit you rely on, design caps/queues/fallbacks around them, and state the real numbers in your final report.
- **No fake features.** Do not fake a cloud computer, a browser, a connector, 24/7 execution, or a model you are not actually calling. If something cannot be real in v1 on a free/no-card stack, build the honest subset, label the rest clearly in-app as coming later, and list it in your report as not done.
- **Secrets never in client code, chat, or this prompt.** All API keys live server-side in environment variables / secure storage only. Give me the list of environment variable names you need, never values.
- **No location mentions** in any public copy.
- Clean, professional code, commits, docs, and public copy.

## Models: S1 and S2, with an effort slider

- **S1 = Gemini Hydrogen.** Free for everyone who signs up.
- **S2 = Gemini Helium.** The stronger tier. It is a subscription, but **never paid with money**: S2 unlocks by **inviting friends** (they sign up through your invite link) **and/or earning credits** (daily rewards and in-app tasks). Build both routes: invite tracking with anti-abuse checks, a credit balance with earn/spend history, and S2 time granted in clear amounts (make the numbers configurable server-side; sensible defaults: a small number of successful invites or a credit balance buys a block of S2 days).
- **Effort slider: Low / Medium / High / Max**, in the chat composer, settable per jolt as a default and per message as an override. Low = minimal thinking, fast, quota-saving. Medium = default everyday work. High = deep thinking. Max = maximum thinking effort (xhigh) for the hardest tasks; Max is S2-only and consumes credits/quota fastest. Show the user what each level costs in usage before they burn it.
- **Quota honesty:** Gemini free-tier quotas are per project, not per user, and the strong models have low daily caps. Build a provider router with announced fallbacks (S1: Hydrogen → Flash-Lite → Gemma → Groq gpt-oss; S2: Helium → Hydrogen → Groq gpt-oss-120b / OpenRouter free models), per-user daily caps, fair queues, and priority for S2. A jolt must never silently die on a 429/503: retry with backoff, fall back, and tell the user which model actually answered when it matters. Never farm quotas with multiple accounts — that gets accounts banned.
- Clear S1 vs S2 limits in-app: number of jolts, jolts running in parallel, browsers running at once, routines, connectors, memory, and daily usage.

## Every jolt has its own browser and its own computer

This is a core differentiator: unlike Grok Bot's one shared account computer, **each jolt gets its own isolated browser and its own computer/workspace**.

- Per-jolt isolated browser profile: own tabs, cookies, logins, and history. One jolt can never read another jolt's cookies, sessions, or files.
- Real Chromium on the server (headless is fine), streamed live into the jolt's **Computer** panel so the user can watch it work.
- **Take-over:** the user can take control of any jolt's browser to sign in, pass 2FA/CAPTCHA/passkeys, then hand it back. The session persists in that jolt's profile only. Passwords and codes are entered by the user in the live browser or a secure form, never in ordinary chat.
- Per-jolt computer/workspace: own files, downloads, and artifacts, persistent across sessions.
- Browsers/computers **wake when working and sleep when idle** to control cost; state is restored on wake. Concurrency caps by tier (S1 fewer browsers at once, S2 more); extra work queues visibly instead of crashing.
- Approval cards before sensitive actions (sending, publishing, buying, deleting, signing): **Allow once / Always allow / Deny**, with expiry and an audit log. Nothing sensitive happens without the user's configured approval.

## Connectors and skills — installable, by bots too

- **Connectors:** a catalogue of installable connectors (OAuth where the service supports it, least-privilege scopes, multiple accounts per connector, disconnect/revoke). Start with the most useful set you can make real (e.g. Gmail, Google Calendar, Google Drive, GitHub, Notion, Slack, X) and an MCP client so users and jolts can add MCP servers. Where no API exists, the jolt uses its own browser instead.
- **Skills:** installable skill packs that teach a jolt how to do a task (steps, decision rules, expected output, safety boundaries). Users can browse, install, enable/disable per jolt, and save a successful task as a new skill. A skill/connector store UI with search, categories, and clear permission summaries before install.
- **Bots can install:** a jolt can propose and, within the user's approval rules, install connectors and skills for itself. Installing anything that grants new account access or new permissions always needs a user approval card showing exactly what access it grants.
- **The main jolt** (see below) can install connectors and skills **for itself, for any other jolt, and for everybody** (all of the user's jolts at once), subject to the same approval rules.

## The main jolt commands the team

- Every user has a **main jolt** (Chief of Staff): the first jolt created, clearly badged, changeable in settings.
- The main jolt can: receive a big task and split it across specialist jolts; **command other jolts** (assign, reprioritise, pause, cancel); **start other jolts' browsers and computers**; start tasks and routines on their behalf; install connectors/skills for itself, others, or everybody; collect results and report back as one summary.
- Jolts can message each other and hand work off, with visible handoff lines in chat ("Main → Researcher: …") so the user can always see who is doing what. Group chats with multiple jolts plus the user.
- Guardrails: command loops and runaway task spawning must be capped (depth, count, usage budget per task); the user can pause the whole team with one tap; every command the main jolt issues is in the audit log.

## Avatars — like Grok bots and dots, and changeable

- Every jolt has an **avatar**: a cute, recognisable character face/icon in the style of Grok Bot / dots avatars — original artwork, not copied. A built-in avatar library (varied characters, colours, accessories) plus generated avatar options.
- Avatars are **changeable any time**: pick from the library, change colour/accessory, upload your own photo/image, or regenerate. Changes apply everywhere instantly (sidebar, chat, group chat, notifications, templates).
- Avatar states animate: idle, working (typing/thinking), waiting for you, done, blocked. The sidebar roster shows avatar + name + live status at a glance.
- The main jolt's avatar carries a clear main/leader badge.

## Core product features

- Public signup/login, profiles, settings, privacy controls, data export, account deletion.
- Create/edit/delete jolts: name, avatar, role/title, instructions, personality, model tier (S1/S2), effort default, tools/connectors/skills, memory, approval rules.
- Messenger-like layout: sidebar roster (working / waiting / finished / needs you), central chat (1:1 and group), and a jolt detail panel with **Details** (tasks + routines), **Library** (files/pages/artifacts the jolt produced), and **Computer** (live browser/computer view + take-over).
- Pin favourite jolts, group jolts, search chats/tasks/files.
- Task system: queued / working / needs approval / blocked / done / failed, live progress and activity feed, artifacts in the Library.
- **Routines:** assign a workflow to a jolt on a schedule or event trigger (new email, message, PR); pause/resume; run history with success/failure and failure reasons; usage shown per run.
- **Teach a task:** let the user demonstrate a browser workflow and turn it into a draft skill/routine for review. If this cannot be real in v1, say so and phase it — do not fake it.
- **Memory:** per-jolt memory plus global user memory; user can view, edit, and delete memories. Sharing a jolt as a template strips private memory, secrets, logins, and private files.
- **Templates:** share a configured jolt as a template/link; recipients copy it into their account and connect their own tools. A starter template gallery (e.g. Inbox Manager, Researcher, Chief of Staff, Meeting Recap).
- Voice dictation in the composer on web and mobile.
- Notifications (push on mobile, in-app on web) for needs-approval / done / blocked.

## Coding and live preview inside the app

Users must never need to copy code out or download files just to see or run what a jolt made. Everything happens inside jolts:

- **In-app code editor:** file tree, tabs, syntax highlighting, search/replace, and editing by both the user and the jolt, with live diffs showing exactly what the jolt changed (accept/reject per change).
- **Live preview:** websites, web apps, games, and UI the jolt builds render in a live preview pane beside the chat, updating as the jolt edits. Device-size toggles (phone/tablet/desktop), refresh, and open-in-browser. A shareable preview link the user can send to anyone.
- **Run code in-app:** sandboxed execution with a terminal/console view, logs, errors explained in plain language, and one-tap "ask jolt to fix" on any error. Install packages inside the sandbox, never on the user's device.
- **Projects:** each coding project lives in the jolt's computer/workspace with version history/undo, so nothing is ever lost. Export/download and GitHub connect + commit/push/pull-request are available, but optional — never required to see the result.
- **Documents and media preview:** documents, spreadsheets, slides, PDFs, images, audio, and video preview and edit in-app (editable Pages/artifacts with live data), stored in the Library.
- **Publish:** one-tap publish of a finished site/app to a public link, with unpublish. Publishing always needs an approval card.
- Sandbox safety: code runs isolated per user/jolt with CPU/time/network limits by tier; no access to other users' data, platform secrets, or the host.

## More features (build the real ones, phase honestly)

- Proactive suggestions from the main jolt (things it noticed, routines worth creating), easy to dismiss permanently.
- Global search across chats, tasks, files, memories, skills, and connectors.
- Usage dashboard: S1/S2 usage, credits, invites, per-jolt activity, quota reset times.
- Owner/admin panel for me: user counts, usage, abuse reports, feature flags, S2 grant/revoke, announcement banner.
- Onboarding that creates the user's main jolt and first specialist in under a minute, with starter templates.
- Accessibility: full keyboard navigation, screen-reader labels, Reduce Motion and Reduce Transparency support, readable contrast over glass.
- Localisation-ready strings; English first.
- Offline-friendly mobile: read chats/tasks offline, queue messages, sync on reconnect.

## UI, animation, and Liquid Glass

- Dark, premium, messenger-like UI. Springy panel transitions, approval cards sliding in, computer view expanding smoothly, working/typing states, status changes that feel alive. Recreate the *feel* of the category leaders; do not claim or copy their exact proprietary animation specs.
- **Website Liquid Glass:** use the open-source **Glisse** library (https://github.com/0kzh/glisse, MIT, `npm install glisse`; it has an agent skill: `npx skills add 0kzh/glisse`) for the app chrome — sidebar, tab bar, sheets, menus, controls. Real refraction, not fake blur-only glassmorphism. Solid, readable fallback for Reduce Transparency, unsupported browsers, and performance limits. (Alternative if the stack demands it: bilalgursen/liquid-glass — pick one, do not mix heavy glass libraries without a performance reason.)
- **iOS `.ipa`:** native Apple Liquid Glass — SwiftUI `glassEffect()`, `GlassEffectContainer` for grouped/morphing glass, `.glassEffect(.regular.interactive())` for tappable custom controls, native tab bar/navigation/toolbars/sheets adopting Liquid Glass on iOS 26+. Glass on floating navigation/control chrome above content, not on all content. Fallbacks for older iOS and Reduce Transparency. Do not require a paid Apple Developer account or App Store path; deliver the `.ipa` and clear install instructions.
- **Android `.apk`:** matching UI; Liquid Glass where practical (e.g. Kyant0/AndroidLiquidGlass, Apache 2.0) with fallbacks for older Android and performance. Signed APK with build and update instructions.

## Backend, security, and abuse controls

- Tenant isolation between public users; per-jolt isolation for browser profiles, files, memory, and connector tokens.
- Encrypted storage for connector tokens and browser profiles; least-privilege scopes; audit log for approvals, installs, commands, and sensitive actions.
- Prompt-injection defences: web pages, emails, and tool outputs are untrusted input and must never override the user's instructions or approval rules.
- Rate limits, spam/abuse controls, invite/credit anti-farming checks, usage budgets per user/jolt/task.
- Privacy policy, terms, content/reporting controls appropriate for a public product.
- Verify every host/model/service you choose is genuinely usable with no card for this project, end to end, or label it dead/unverified in your report. Prefer free tiers with published limits; design so hitting a cap degrades gracefully (queue, fallback, clear message) instead of breaking.

## Delivery and proof

- Build all three surfaces for real: website, iOS `.ipa`, Android `.apk`, sharing one backend and account system.
- Provide: repo structure, setup/run/build instructions, environment variable names (no values), a test account flow, and screenshots or recordings of the exact surfaces (landing, signup, roster, chat, group chat, Computer panel with a real browser working, approval card, effort slider, S1/S2 and invites/credits screens, connector/skill store, avatar picker, code editor + live preview).
- Test and report: signup, jolt creation, avatar change, 1:1 and group chat, main jolt commanding another jolt and starting its browser, task states, approval card flow, routine creation/run, connector/skill install (including main jolt installing for everybody), S1/S2 gating, invite + credit unlock, effort slider levels, in-app coding with live preview and sandboxed run (no copy-paste or download needed to see results), document/media preview, publish link, Liquid Glass fallbacks, mobile layouts, and successful `.ipa`/`.apk` builds.
- Final report must be truthful and split into: **done and proven / done but unproven / not done / blocked**, with the exact blocker and the next legitimate route for anything blocked. Merged code or answering endpoints alone do not count as done — it counts when I can open it and use it.

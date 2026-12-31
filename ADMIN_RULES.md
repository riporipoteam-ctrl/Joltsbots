# jolts 1.0.51 — database rules for the full Admin page

Everything in jolts lives in Firebase Realtime Database under `jolts/`. The rules allow each
account to read and write only its own tree (`jolts/users/<uid>`, `jolts/jolts/<uid>`,
`jolts/messages/<uid>`, `jolts/chats/<uid>`). That is why Settings → Admin can only see and
change YOUR account, while plans / coins / usage reset for yourself work directly in the app.

To let `ripoteam6000@gmail.com` list every account, grant Plus/Max or coins to any email, reset
usage for everyone and publish announcements:

1. Open Firebase console → Realtime Database → Rules for project `ripoai-dff5d`.
2. Replace your existing `"jolts"` block inside `"rules"` with the block below (keep any other top-level keys your rules already have).
3. Publish, then reopen Settings → Admin in Jolts. The user list and “Give a plan or coins” for any email will work.

```json
{
  "jolts": {
    "chats": {
      "$uid": {
        ".read": "auth != null && auth.uid === $uid",
        ".write": "auth != null && auth.uid === $uid"
      }
    },
    "inviteCodes": {
      "$code": {
        ".read": "auth != null",
        ".write": "auth != null && !data.exists()"
      }
    },
    "inviteRewards": {
      "$uid": {
        ".read": "auth != null && auth.uid === $uid",
        ".write": "auth != null"
      }
    },
    "jolts": {
      "$uid": {
        ".read": "auth != null && auth.uid === $uid",
        ".write": "auth != null && auth.uid === $uid"
      }
    },
    "messages": {
      "$uid": {
        ".read": "auth != null && auth.uid === $uid",
        ".write": "auth != null && auth.uid === $uid"
      }
    },
    "users": {
      ".read": "auth != null && auth.token.email === 'ripoteam6000@gmail.com'",
      ".write": "auth != null && auth.token.email === 'ripoteam6000@gmail.com'",
      "$uid": {
        ".read": "auth != null && auth.uid === $uid",
        ".write": "auth != null && auth.uid === $uid"
      }
    },
    "announcements": {
      ".read": "auth != null",
      ".write": "auth != null && auth.token.email === 'ripoteam6000@gmail.com'"
    }
  }
}
```

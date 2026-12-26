import Foundation
import FirebaseAuth
import FirebaseDatabase

struct BackendError: LocalizedError {
    var message: String
    var errorDescription: String? { message }
}

/// Everything the app stores lives in Firebase: accounts in Firebase Auth, data in the
/// Realtime Database under `jolts/` (one private tree per user id).
final class Backend {
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()
    // First use must be after FirebaseConfig.configure(). Calling the database
    // before that raises an ObjC exception and iOS closes the app.
    private lazy var root: DatabaseReference = Database.database(url: FirebaseConfig.databaseURL).reference().child("jolts")

    // MARK: - ids and time

    static func newId() -> String {
        let chars = Array("abcdefghijklmnopqrstuvwxyz0123456789")
        return String((0..<20).map { _ in chars.randomElement()! })
    }

    static func nowMs() -> Double { Date().timeIntervalSince1970 * 1000 }

    // MARK: - Firebase value bridge

    private func encode<T: Encodable>(_ value: T) -> Any {
        guard let data = try? encoder.encode(value),
              let obj = try? JSONSerialization.jsonObject(with: data) else { return [String: Any]() }
        return obj
    }

    private func decode<T: Decodable>(_ type: T.Type, _ value: Any) -> T? {
        guard JSONSerialization.isValidJSONObject(value),
              let data = try? JSONSerialization.data(withJSONObject: value) else { return nil }
        return try? decoder.decode(type, from: data)
    }

    private func get<T: Decodable>(_ path: String, as type: T.Type) async throws -> T? {
        let snap = try await root.child(path).getData()
        guard snap.exists(), let value = snap.value else { return nil }
        return decode(type, value)
    }

    private func set<T: Encodable>(_ path: String, _ value: T) async throws {
        try await root.child(path).setValue(encode(value))
    }

    private func list<T: Decodable>(_ path: String, as type: T.Type) async throws -> [T] {
        let snap = try await root.child(path).getData()
        var out: [T] = []
        for child in snap.children {
            guard let child = child as? DataSnapshot, let value = child.value, let item = decode(type, value) else { continue }
            out.append(item)
        }
        return out
    }

    // MARK: - auth

    private func friendlyAuthError(_ error: Error) -> Error {
        let ns = error as NSError
        switch ns.code {
        case 17007: return BackendError(message: "That email already has an account. Try logging in.")
        case 17008: return BackendError(message: "That email address doesn't look right.")
        case 17026: return BackendError(message: "Use a password with at least 6 characters.")
        case 17009, 17011, 17004: return BackendError(message: "Email or password is incorrect.")
        case 17010: return BackendError(message: "Too many tries. Wait a few minutes and try again.")
        case 17020: return BackendError(message: "Can't reach Firebase. Check your internet connection.")
        default: return BackendError(message: error.localizedDescription)
        }
    }

    var currentUID: String? { Auth.auth().currentUser?.uid }

    func signUp(email: String, name: String, password: String) async throws -> Me {
        do {
            let result = try await Auth.auth().createUser(withEmail: email, password: password)
            let change = result.user.createProfileChangeRequest()
            change.displayName = name
            try? await change.commitChanges()
            return try await ensureProfile(uid: result.user.uid, email: email, name: name, fresh: true)
        } catch let e as BackendError {
            throw e
        } catch {
            throw friendlyAuthError(error)
        }
    }

    func signIn(email: String, password: String) async throws -> Me {
        do {
            let result = try await Auth.auth().signIn(withEmail: email, password: password)
            let user = result.user
            let name = user.displayName?.isEmpty == false ? user.displayName! : String((user.email ?? "You").split(separator: "@").first ?? "You")
            return try await ensureProfile(uid: user.uid, email: user.email ?? email, name: name)
        } catch let e as BackendError {
            throw e
        } catch {
            throw friendlyAuthError(error)
        }
    }

    func signOut() {
        try? Auth.auth().signOut()
    }

    func sendPasswordReset(email: String) async throws {
        do { try await Auth.auth().sendPasswordReset(withEmail: email) }
        catch { throw friendlyAuthError(error) }
    }

    // MARK: - profile and first-run team

    /// Loads the user's profile. A new account gets its profile, main jolt, one specialist
    /// and their chats, so there is no separate onboarding step.
    func ensureProfile(uid: String, email: String, name: String, fresh: Bool = false) async throws -> Me {
        if !fresh, var existing = try await get("users/\(uid)", as: Me.self) {
            // Backfill profiles created before credits and invite codes existed.
            if existing.credits == nil || existing.inviteCode == nil {
                if existing.credits == nil { existing.credits = 10 }
                if existing.inviteCode == nil {
                    let code = Self.makeInviteCode()
                    existing.inviteCode = code
                    try? await root.child("inviteCodes/\(code)").setValue(uid)
                }
                try? await set("users/\(uid)", existing)
            }
            return existing
        }

        let mainJolt = JoltTemplate.chiefOfStaff.jolt
        var me = Me(id: uid, email: email, name: name, createdAt: Backend.nowMs(), mainJoltId: mainJolt.id)
        me.credits = 10
        me.inviteCode = Self.makeInviteCode()
        me.inviteCount = 0
        try await set("users/\(uid)", me)
        if let code = me.inviteCode { try? await root.child("inviteCodes/\(code)").setValue(uid) }

        let team: [Jolt] = [mainJolt, JoltTemplate.researcher.jolt]
        for j in team {
            try await set("jolts/\(uid)/\(j.id)", j)
            _ = try await createChat(uid: uid, kind: "dm", jolts: [j])
        }
        return me
    }

    static func makeInviteCode() -> String { String(newId().prefix(8)).uppercased() }

    /// Saves the whole profile document (credits, S2 window, daily reward, invite code).
    func saveMe(_ me: Me) async throws {
        try await set("users/\(me.id)", me)
    }

    func reloadMe(uid: String) async throws -> Me? {
        try await get("users/\(uid)", as: Me.self)
    }

    /// Redeems a friend's invite code. The reward is queued under the inviter's own
    /// inviteRewards node and only the inviter can collect it, so this works without
    /// writing to another user's profile. Best effort: callers ignore failures.
    func redeemInvite(code raw: String, me: Me) async throws {
        let code = raw.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard !code.isEmpty, code != (me.inviteCode ?? "") else { return }
        let snap = try await root.child("inviteCodes/\(code)").getData()
        guard let inviterUid = snap.value as? String, inviterUid != me.id else { return }
        try await root.child("inviteRewards/\(inviterUid)/\(me.id)").setValue(["credits": 10, "days": 7, "at": Backend.nowMs()])
        var mine = me
        mine.invitedBy = code
        try await set("users/\(me.id)", mine)
    }

    func pendingInviteRewards(uid: String) async throws -> [String] {
        let snap = try await root.child("inviteRewards/\(uid)").getData()
        if !snap.exists() { return [] }
        var ids: [String] = []
        for child in snap.children {
            if let c = child as? DataSnapshot, let key = c.key { ids.append(key) }
        }
        return ids
    }

    func clearInviteRewards(uid: String, ids: [String]) async throws {
        for id in ids { try? await root.child("inviteRewards/\(uid)/\(id)").removeValue() }
    }

    func updateName(uid: String, name: String) async throws -> Me {
        guard var me = try await get("users/\(uid)", as: Me.self) else { throw BackendError(message: "Profile not found.") }
        me.name = name
        try await set("users/\(uid)", me)
        return me
    }

    // MARK: - jolts

    func jolts(uid: String) async throws -> [Jolt] {
        try await list("jolts/\(uid)", as: Jolt.self)
    }

    func createJolt(uid: String, template: JoltTemplate) async throws -> Jolt {
        let jolt = template.jolt
        try await set("jolts/\(uid)/\(jolt.id)", jolt)
        return jolt
    }

    func updateJolt(uid: String, _ jolt: Jolt) async throws {
        var j = jolt
        j.updatedAt = Backend.nowMs()
        try await set("jolts/\(uid)/\(j.id)", j)
    }

    func deleteJolt(uid: String, id: String) async throws {
        try await root.child("jolts/\(uid)/\(id)").removeValue()
        let chats = try await list("chats/\(uid)", as: ChatSummary.self)
        for c in chats where c.joltIds.contains(id) {
            if c.isGroup && c.joltIds.count > 1 { continue }
            try? await root.child("chats/\(uid)/\(c.id)").removeValue()
            try? await root.child("messages/\(uid)/\(c.id)").removeValue()
        }
    }

    // MARK: - chats and messages

    func chats(uid: String) async throws -> [ChatSummary] {
        try await list("chats/\(uid)", as: ChatSummary.self)
    }

    func createChat(uid: String, kind: String, jolts: [Jolt]) async throws -> ChatSummary {
        let existing = try await list("chats/\(uid)", as: ChatSummary.self)
        if kind == "dm", let found = existing.first(where: { !$0.isGroup && $0.joltIds == jolts.map(\.id) }) {
            return found
        }
        let now = Backend.nowMs()
        let chat = ChatSummary(
            id: Backend.newId(),
            kind: kind,
            title: kind == "dm" ? (jolts.first?.name ?? "Chat") : "Group \u00b7 \(jolts.map { $0.name.split(separator: " ").first.map(String.init) ?? $0.name }.joined(separator: ", "))",
            joltIds: jolts.map(\.id),
            jolts: jolts.map(ChatJolt.init(jolt:)),
            preview: "",
            updatedAt: now
        )
        try await set("chats/\(uid)/\(chat.id)", chat)
        if kind == "group" {
            let msg = Message(id: Backend.newId(), chatId: chat.id, fromType: "system", content: "Group chat created with \(jolts.map(\.name).joined(separator: ", ")).", kind: "system", createdAt: now)
            try await set("messages/\(uid)/\(chat.id)/\(msg.id)", msg)
        }
        if kind == "dm", let jolt = jolts.first {
            let hello = Message(
                id: Backend.newId(), chatId: chat.id, fromType: "jolt", fromJoltId: jolt.id, fromName: jolt.name,
                fromAvatar: jolt.avatar,
                content: "Hi, I'm \(jolt.name). \(jolt.role ?? ""). Send me a task and I'll get started.",
                kind: "text", createdAt: now + 1
            )
            try await set("messages/\(uid)/\(chat.id)/\(hello.id)", hello)
        }
        return chat
    }

    func updateChat(uid: String, _ chat: ChatSummary) async throws {
        try await set("chats/\(uid)/\(chat.id)", chat)
    }

    func deleteChat(uid: String, chatId: String) async throws {
        try await root.child("chats/\(uid)/\(chatId)").removeValue()
        try await root.child("messages/\(uid)/\(chatId)").removeValue()
    }

    func messages(uid: String, chatId: String) async throws -> [Message] {
        let all = try await list("messages/\(uid)/\(chatId)", as: Message.self)
        return all.sorted { $0.createdAt < $1.createdAt || ($0.createdAt == $1.createdAt && $0.id < $1.id) }
    }

    func appendMessage(uid: String, _ message: Message) async throws {
        try await set("messages/\(uid)/\(message.chatId)/\(message.id)", message)
    }
}

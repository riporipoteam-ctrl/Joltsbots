import Foundation
import SwiftUI
import FirebaseAuth

@MainActor
final class AppStore: ObservableObject {
    let backend = Backend()

    // S1/S2 economy defaults. Server-side this is configurable; on the phone these are the numbers.
    static let dailyRewardCredits = 5
    static let s2CreditsPerWeek = 25
    static let s2DaysPerReward = 7
    static let inviteCredits = 10

    @Published var me: Me?
    @Published var jolts: [Jolt] = []
    @Published var chats: [ChatSummary] = []
    @Published var messages: [String: [Message]] = [:]
    @Published var typing: [String: Set<String>] = [:]
    @Published var status: [String: String] = [:]   // jolt id -> idle | working | done | blocked
    @Published var booted = false
    @Published var lastError: String?

    var signedIn: Bool { me != nil }

    // MARK: - plan helpers

    var credits: Int { me?.credits ?? 0 }
    var s2Active: Bool { (me?.s2Until ?? 0) > Backend.nowMs() }
    var s2DaysLeft: Int {
        let ms = (me?.s2Until ?? 0) - Backend.nowMs()
        if ms <= 0 { return 0 }
        return max(1, Int((ms / 86_400_000).rounded(.up)))
    }
    var dailyRewardAvailable: Bool { me?.dailyRewardOn != Self.today() }
    var inviteCount: Int { me?.inviteCount ?? 0 }

    static func today() -> String {
        let f = DateFormatter()
        f.calendar = Calendar(identifier: .gregorian)
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f.string(from: Date())
    }

    func jolt(_ id: String?) -> Jolt? {
        guard let id else { return nil }
        return jolts.first { $0.id == id }
    }

    func chat(_ id: String) -> ChatSummary? { chats.first { $0.id == id } }

    func joltStatus(_ id: String) -> String { status[id] ?? "idle" }

    /// S2 only applies while it is active; otherwise the jolt runs on free S1.
    func effectiveTier(for jolt: Jolt) -> String {
        (jolt.tier == "s2" && s2Active) ? "s2" : "s1"
    }

    func effortDefault(for jolt: Jolt?) -> EffortLevel {
        let level = EffortLevel.from(jolt?.effortDefault ?? me?.defaultEffort)
        if level == .max && !s2Active { return .high }
        return level
    }

    // MARK: - lifecycle

    func boot() async {
        if let user = Auth.auth().currentUser {
            do {
                let name = user.displayName?.isEmpty == false ? user.displayName! : String((user.email ?? "You").split(separator: "@").first ?? "You")
                me = try await backend.ensureProfile(uid: user.uid, email: user.email ?? "", name: name)
                await collectInviteRewards()
                await refreshAll()
            } catch {
                lastError = error.localizedDescription
            }
        }
        booted = true
    }

    func signIn(email: String, password: String) async throws {
        me = try await backend.signIn(email: email, password: password)
        await collectInviteRewards()
        await refreshAll()
    }

    func signUp(email: String, name: String, password: String, inviteCode: String = "") async throws {
        me = try await backend.signUp(email: email, name: name, password: password)
        await redeemInvite(inviteCode)
        await refreshAll()
    }

    func signOut() {
        backend.signOut()
        me = nil
        jolts = []
        chats = []
        messages = [:]
        typing = [:]
        status = [:]
        lastError = nil
    }

    // MARK: - sync

    func refreshAll() async {
        guard let me else { return }
        do {
            let fetchedJolts = try await backend.jolts(uid: me.id)
            jolts = fetchedJolts.sorted { a, b in
                let pa = a.pinned ?? false, pb = b.pinned ?? false
                if pa != pb { return pa }
                if (a.isMain ?? false) != (b.isMain ?? false) { return a.isMain ?? false }
                return (a.createdAt ?? 0) < (b.createdAt ?? 0)
            }
            let fetchedChats = try await backend.chats(uid: me.id)
            chats = fetchedChats.map { raw -> ChatSummary in
                var c = raw
                let members = c.joltIds.compactMap { id in fetchedJolts.first { $0.id == id } }
                c.jolts = members.map(ChatJolt.init(jolt:))
                if !c.isGroup, let first = members.first { c.title = first.name }
                if c.isGroup, !members.isEmpty {
                    c.title = "Group · \(members.map { $0.name.split(separator: " ").first.map(String.init) ?? $0.name }.joined(separator: ", "))"
                }
                return c
            }.sorted { ($0.updatedAt ?? 0) > ($1.updatedAt ?? 0) }
        } catch {
            lastError = error.localizedDescription
        }
    }

    func loadMessages(_ chatId: String) async {
        guard let me else { return }
        do {
            let list = try await backend.messages(uid: me.id, chatId: chatId)
            let known = Set(list.map(\.id))
            let pending = (messages[chatId] ?? []).filter { !known.contains($0.id) }
            messages[chatId] = (list + pending).sorted { $0.createdAt < $1.createdAt }
        } catch {
            lastError = error.localizedDescription
        }
    }

    // MARK: - jolts

    func addJolt(_ template: JoltTemplate) async {
        guard let me else { return }
        do {
            let j = try await backend.createJolt(uid: me.id, template: template)
            _ = try await backend.createChat(uid: me.id, kind: "dm", jolts: [j])
            await refreshAll()
        } catch { lastError = error.localizedDescription }
    }

    func saveJolt(_ jolt: Jolt) async {
        guard let me else { return }
        do {
            try await backend.updateJolt(uid: me.id, jolt)
            await refreshAll()
        } catch { lastError = error.localizedDescription }
    }

    func togglePin(_ jolt: Jolt) async {
        var j = jolt
        j.pinned = !(jolt.pinned ?? false)
        await saveJolt(j)
    }

    func deleteJolt(_ jolt: Jolt) async {
        guard let me else { return }
        do {
            try await backend.deleteJolt(uid: me.id, id: jolt.id)
            await refreshAll()
        } catch { lastError = error.localizedDescription }
    }

    func updateName(_ name: String) async {
        guard let me else { return }
        do {
            self.me = try await backend.updateName(uid: me.id, name: name)
        } catch { lastError = error.localizedDescription }
    }

    // MARK: - chats

    func openDM(with jolt: Jolt) async -> ChatSummary? {
        guard let me else { return nil }
        if let existing = chats.first(where: { !$0.isGroup && $0.joltIds == [jolt.id] }) { return existing }
        do {
            let chat = try await backend.createChat(uid: me.id, kind: "dm", jolts: [jolt])
            await refreshAll()
            return chat
        } catch { lastError = error.localizedDescription; return nil }
    }

    func createGroup(with joltIds: [String]) async -> ChatSummary? {
        guard let me else { return nil }
        let members = joltIds.compactMap { id in jolts.first { $0.id == id } }
        guard !members.isEmpty else { return nil }
        do {
            let chat = try await backend.createChat(uid: me.id, kind: "group", jolts: members)
            await refreshAll()
            return chat
        } catch { lastError = error.localizedDescription; return nil }
    }

    func deleteChat(_ chat: ChatSummary) async {
        guard let me else { return }
        do {
            try await backend.deleteChat(uid: me.id, chatId: chat.id)
            messages[chat.id] = nil
            await refreshAll()
        } catch { lastError = error.localizedDescription }
    }

    // MARK: - credits and invites

    private func persistMe() async {
        guard let m = me else { return }
        do { try await backend.saveMe(m) } catch { lastError = error.localizedDescription }
    }

    private func spendCredits(_ amount: Int) async {
        guard amount > 0, var m = me, (m.credits ?? 0) >= amount else { return }
        m.credits = (m.credits ?? 0) - amount
        me = m
        await persistMe()
    }

    func claimDailyReward() async {
        guard var m = me else { return }
        let today = Self.today()
        guard m.dailyRewardOn != today else { return }
        m.credits = (m.credits ?? 0) + Self.dailyRewardCredits
        m.dailyRewardOn = today
        me = m
        await persistMe()
    }

    func unlockS2() async {
        guard var m = me else { return }
        guard (m.credits ?? 0) >= Self.s2CreditsPerWeek else {
            lastError = "S2 needs \(Self.s2CreditsPerWeek) credits. You have \(m.credits ?? 0)."
            return
        }
        m.credits = (m.credits ?? 0) - Self.s2CreditsPerWeek
        m.s2Until = max(m.s2Until ?? 0, Backend.nowMs()) + Double(Self.s2DaysPerReward * 86_400_000)
        me = m
        await persistMe()
    }

    /// Applies invite rewards queued for this user by friends who signed up with the code.
    func collectInviteRewards() async {
        guard var m = me else { return }
        guard let ids = try? await backend.pendingInviteRewards(uid: m.id), !ids.isEmpty else { return }
        let count = ids.count
        m.credits = (m.credits ?? 0) + count * Self.inviteCredits
        m.s2Until = max(m.s2Until ?? 0, Backend.nowMs()) + Double(count * Self.s2DaysPerReward * 86_400_000)
        m.inviteCount = (m.inviteCount ?? 0) + count
        me = m
        await persistMe()
        try? await backend.clearInviteRewards(uid: m.id, ids: ids)
    }

    /// Friend's code redeemed after sign-up. Best effort: needs the invite index to be readable.
    func redeemInvite(_ raw: String) async {
        guard let m = me else { return }
        let code = raw.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard !code.isEmpty else { return }
        try? await backend.redeemInvite(code: code, me: m)
        if let fresh = try? await backend.reloadMe(uid: m.id) { me = fresh }
    }

    // MARK: - sending and AI replies

    func send(chatId: String, text: String, targetJoltId: String?, effort: EffortLevel) async {
        guard let me else { return }
        let chat = self.chat(chatId)
        let userMessage = Message(id: Backend.newId(), chatId: chatId, fromType: "user", content: text, kind: "text", createdAt: Backend.nowMs())
        messages[chatId, default: []].append(userMessage)

        do {
            try await backend.appendMessage(uid: me.id, userMessage)
            await touchChat(chatId: chatId, preview: text)
        } catch {
            messages[chatId]?.removeAll { $0.id == userMessage.id }
            lastError = error.localizedDescription
            return
        }

        let targets: [Jolt]
        if chat?.isGroup == true {
            if let targetJoltId, let j = jolt(targetJoltId) { targets = [j] }
            else { targets = (chat?.joltIds ?? []).compactMap { jolt($0) } }
        } else {
            targets = (chat?.joltIds ?? []).compactMap { jolt($0) }
        }
        guard !targets.isEmpty else { return }

        if Secrets.geminiKey.isEmpty {
            await appendSystem(chatId: chatId, text: "AI replies are not available right now.")
            return
        }

        // Max is S2-only and costs credits. Fall back to High when it is not available.
        var chosen = effort
        if chosen == .max {
            if !s2Active {
                chosen = .high
                await appendSystem(chatId: chatId, text: "Max effort is S2-only, so this message ran at High.")
            } else if credits < EffortLevel.max.credits {
                chosen = .high
                await appendSystem(chatId: chatId, text: "Max needs 2 credits and you have \(credits), so this message ran at High.")
            } else {
                await spendCredits(EffortLevel.max.credits)
            }
        }

        for j in targets {
            status[j.id] = "working"
            typing[chatId, default: []].insert(j.id)
            await generateReply(chatId: chatId, jolt: j, effort: chosen)
            typing[chatId]?.remove(j.id)
        }
    }

    private func generateReply(chatId: String, jolt: Jolt, effort: EffortLevel) async {
        guard let me else { return }
        let key = Secrets.geminiKey
        guard !key.isEmpty else { return }
        let tier = effectiveTier(for: jolt)
        do {
            let history = Array((messages[chatId] ?? []).filter { $0.fromType != "system" }.suffix(24))
            let contents = Self.geminiContents(history)
            let result = try await GeminiClient(apiKey: key).reply(system: systemPrompt(for: jolt), contents: contents, effort: effort, tier: tier)
            let reply = Message(
                id: Backend.newId(), chatId: chatId, fromType: "jolt", fromJoltId: jolt.id, fromName: jolt.name,
                fromAvatar: jolt.avatar, content: result.text, kind: "text",
                meta: ["model": .string(result.model), "effort": .string(effort.rawValue), "tier": .string(tier)],
                createdAt: Backend.nowMs()
            )
            messages[chatId, default: []].append(reply)
            try await backend.appendMessage(uid: me.id, reply)
            await touchChat(chatId: chatId, preview: result.text)
            status[jolt.id] = "done"
        } catch {
            status[jolt.id] = "blocked"
            await appendSystem(chatId: chatId, text: "\(jolt.name) couldn't reply: \(error.localizedDescription)")
        }
    }

    private func touchChat(chatId: String, preview: String) async {
        guard let me else { return }
        guard var c = chats.first(where: { $0.id == chatId }) else { return }
        c.preview = String(preview.prefix(140))
        c.updatedAt = Backend.nowMs()
        if let i = chats.firstIndex(where: { $0.id == chatId }) { chats[i] = c }
        try? await backend.updateChat(uid: me.id, c)
    }

    private func appendSystem(chatId: String, text: String) async {
        guard let me else { return }
        let msg = Message(id: Backend.newId(), chatId: chatId, fromType: "system", content: text, kind: "system", createdAt: Backend.nowMs())
        messages[chatId, default: []].append(msg)
        try? await backend.appendMessage(uid: me.id, msg)
    }

    private func systemPrompt(for jolt: Jolt) -> String {
        var parts = ["You are \(jolt.name), an AI teammate (a \"jolt\") in the jolts app."]
        if let role = jolt.role, !role.isEmpty { parts.append("Your role: \(role).") }
        if let personality = jolt.personality, !personality.isEmpty { parts.append("Personality: \(personality)") }
        if let instructions = jolt.instructions, !instructions.isEmpty { parts.append("Instructions:\n\(instructions)") }
        parts.append("Reply as \(jolt.name) in clean plain text. Be useful and direct. You have no internet access, no browser and no tools on this iPhone; if a request needs those, say so plainly.")
        return parts.joined(separator: "\n\n")
    }

    /// Turns the chat history into Gemini `contents`. Older messages stay as context only.
    private static func geminiContents(_ history: [Message]) -> [[String: Any]] {
        var contents: [[String: Any]] = []
        for m in history {
            let role = m.fromType == "user" ? "user" : "model"
            var text = m.content
            if m.fromType == "jolt", let name = m.fromName, !name.isEmpty {
                text = "[\(name)] \(text)"
            }
            // Gemini wants alternating turns; merge same-role neighbours.
            if let last = contents.last, (last["role"] as? String) == role,
               var parts = last["parts"] as? [[String: Any]] {
                parts.append(["text": text])
                contents[contents.count - 1]["parts"] = parts
            } else {
                contents.append(["role": role, "parts": [["text": text]]])
            }
        }
        while let first = contents.first, (first["role"] as? String) != "user" { contents.removeFirst() }
        if contents.isEmpty { contents.append(["role": "user", "parts": [["text": "Say hi."]]]) }
        return contents
    }
}

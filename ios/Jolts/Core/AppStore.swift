import Foundation
import SwiftUI
import FirebaseAuth

@MainActor
final class AppStore: ObservableObject {
    let backend = Backend()

    @Published var me: Me?
    @Published var jolts: [Jolt] = []
    @Published var chats: [ChatSummary] = []
    @Published var messages: [String: [Message]] = [:]
    @Published var typing: [String: Set<String>] = [:]
    @Published var booted = false
    @Published var lastError: String?
    @Published var selectedTab = 0
    @Published var hasGeminiKey = !(Keychain.get(AppStore.geminiKeyName) ?? "").isEmpty

    static let geminiKeyName = "gemini"

    var signedIn: Bool { me != nil }

    func jolt(_ id: String?) -> Jolt? {
        guard let id else { return nil }
        return jolts.first { $0.id == id }
    }

    func chat(_ id: String) -> ChatSummary? { chats.first { $0.id == id } }

    // MARK: - lifecycle

    func boot() async {
        if let user = Auth.auth().currentUser {
            do {
                let name = user.displayName?.isEmpty == false ? user.displayName! : String((user.email ?? "You").split(separator: "@").first ?? "You")
                me = try await backend.ensureProfile(uid: user.uid, email: user.email ?? "", name: name)
                await refreshAll()
            } catch {
                lastError = error.localizedDescription
            }
        }
        booted = true
    }

    func signIn(email: String, password: String) async throws {
        me = try await backend.signIn(email: email, password: password)
        await refreshAll()
    }

    func signUp(email: String, name: String, password: String) async throws {
        me = try await backend.signUp(email: email, name: name, password: password)
        await refreshAll()
    }

    func signOut() {
        backend.signOut()
        me = nil
        jolts = []
        chats = []
        messages = [:]
        typing = [:]
        lastError = nil
        selectedTab = 0
    }

    // MARK: - sync

    func refreshAll() async {
        guard let me else { return }
        do {
            let fetchedJolts = try await backend.jolts(uid: me.id)
            jolts = fetchedJolts.sorted { a, b in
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
            // Keep optimistic local messages that the database has not returned yet.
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

    func deleteJolt(_ jolt: Jolt) async {
        guard let me else { return }
        do {
            try await backend.deleteJolt(uid: me.id, id: jolt.id)
            await refreshAll()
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

    // MARK: - sending and AI replies

    func send(chatId: String, text: String, targetJoltId: String?) async {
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

        if (Keychain.get(Self.geminiKeyName) ?? "").isEmpty {
            await appendSystem(chatId: chatId, text: "Add your free Gemini API key in Settings to get replies from \(targets.map(\.name).joined(separator: ", ")).")
            return
        }

        for j in targets {
            typing[chatId, default: []].insert(j.id)
            await generateReply(chatId: chatId, jolt: j)
            typing[chatId]?.remove(j.id)
        }
    }

    private func generateReply(chatId: String, jolt: Jolt) async {
        guard let me else { return }
        guard let key = Keychain.get(Self.geminiKeyName), !key.isEmpty else { return }
        do {
            let history = Array((messages[chatId] ?? []).filter { $0.fromType != "system" }.suffix(20))
            let contents = Self.geminiContents(history)
            let result = try await GeminiClient(apiKey: key).reply(system: systemPrompt(for: jolt), contents: contents)
            let reply = Message(
                id: Backend.newId(), chatId: chatId, fromType: "jolt", fromJoltId: jolt.id, fromName: jolt.name,
                fromAvatar: jolt.avatar, content: result.text, kind: "text",
                meta: ["model": .string(result.model)], createdAt: Backend.nowMs()
            )
            messages[chatId, default: []].append(reply)
            try await backend.appendMessage(uid: me.id, reply)
            await touchChat(chatId: chatId, preview: result.text)
        } catch {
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
        parts.append("Reply as \(jolt.name) in clean plain text. Be useful and direct. You have no internet access, no browser and no tools; if a request needs those, say so plainly.")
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

    // MARK: - Gemini key

    func saveGeminiKey(_ raw: String) {
        let key = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        Keychain.set(key.isEmpty ? nil : key, Self.geminiKeyName)
        hasGeminiKey = !key.isEmpty
    }
}

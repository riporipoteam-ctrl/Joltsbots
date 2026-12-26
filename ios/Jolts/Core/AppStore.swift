import Foundation
import SwiftUI
import UserNotifications

/// Outgoing message saved while offline; sent in order on reconnect.
struct QueuedMessage: Codable, Hashable, Identifiable {
    var id: String
    var chatId: String
    var content: String
    var effort: Effort
    var joltId: String?
    var createdAt: Double
}

/// What survives app restarts and offline use, per account.
struct OfflineSnapshot: Codable {
    var me: Me?
    var config: PublicConfig?
    var jolts: [Jolt] = []
    var chats: [ChatSummary] = []
    var messages: [String: [Message]] = [:]
    var tasks: [String: [TaskView]] = [:]
    var approvals: [ApprovalView] = []
    var outbox: [QueuedMessage] = []
    var seenNotificationIds: [String] = []
}

enum DiskCache {
    private static var dir: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("jolts", isDirectory: true)
        try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        return base
    }
    private static func file(_ key: String) -> URL { dir.appendingPathComponent("cache-\(key).json") }
    static func load(_ key: String) -> OfflineSnapshot? {
        guard let d = try? Data(contentsOf: file(key)) else { return nil }
        return try? JSONDecoder().decode(OfflineSnapshot.self, from: d)
    }
    static func save(_ snap: OfflineSnapshot, key: String) {
        guard let d = try? JSONEncoder().encode(snap) else { return }
        try? d.write(to: file(key), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
    static func clear(_ key: String) { try? FileManager.default.removeItem(at: file(key)) }
}

@MainActor
final class AppStore: ObservableObject {
    let api = APIClient()

    @Published var me: Me?
    @Published var config: PublicConfig?
    @Published var jolts: [Jolt] = []
    @Published var chats: [ChatSummary] = []
    @Published var messages: [String: [Message]] = [:]
    @Published var tasks: [String: [TaskView]] = [:]
    @Published var approvals: [ApprovalView] = []
    @Published var outbox: [QueuedMessage] = []
    @Published var offline = false
    @Published var lastError: String?
    @Published var booted = false
    @Published var baseURLString: String = UserDefaults.standard.string(forKey: APIClient.baseURLKey) ?? APIClient.defaultBaseURL

    // Debug-only deep links used by CI screenshots.
    @Published var selectedTab: Int = 0
    @Published var autoOpenChatId: String?
    @Published var autoOpenJoltId: String?
    @Published var autoOpenComputer = false

    private var seenNotificationIds: Set<String> = []
    private var pollTask: Task<Void, Never>?

    var signedIn: Bool { me != nil && api.token != nil }
    var needsOnboarding: Bool { signedIn && me?.settings?.onboarded == false }
    var tier: Tier { me?.tier ?? .s1 }
    var limits: TierLimits? { config?.limits?[tier.rawValue] }
    var pendingApprovals: [ApprovalView] { approvals.filter { $0.status == "pending" } }
    private var cacheKey: String { me?.id ?? "anon" }

    func jolt(_ id: String?) -> Jolt? { jolts.first { $0.id == id } }

    // MARK: lifecycle

    func boot() async {
        api.token = Keychain.get()
        if api.token != nil, let lastUser = UserDefaults.standard.string(forKey: "jolts.lastUser"), let snap = DiskCache.load(lastUser) {
            apply(snapshot: snap)
        }
        booted = true
        await loadConfig()
        if api.token != nil { await refreshAll() }
        startPolling()
    }

    func setBaseURL(_ s: String) {
        let trimmed = s.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let u = URL(string: trimmed), u.scheme == "https" || u.scheme == "http" else {
            lastError = "Enter a full URL starting with https://"
            return
        }
        UserDefaults.standard.set(trimmed, forKey: APIClient.baseURLKey)
        baseURLString = trimmed
        Task { await loadConfig() }
    }

    func loadConfig() async {
        do { config = try await api.config(); offline = false }
        catch let e as APIError where e.isOffline { offline = true }
        catch { lastError = error.localizedDescription }
    }

    func signIn(email: String, password: String) async throws {
        let r = try await api.login(email: email, password: password)
        await adopt(r)
    }

    func signUp(email: String, name: String, password: String, invite: String?) async throws {
        let r = try await api.signup(email: email, name: name, password: password, inviteCode: invite?.isEmpty == true ? nil : invite)
        await adopt(r)
    }

    func adoptToken(_ token: String) async {
        api.token = token
        Keychain.set(token)
        await refreshAll()
    }

    private func adopt(_ r: AuthResponse) async {
        api.token = r.token
        Keychain.set(r.token)
        me = r.user
        UserDefaults.standard.set(r.user.id, forKey: "jolts.lastUser")
        if let snap = DiskCache.load(r.user.id) { apply(snapshot: snap) }
        await refreshAll()
        await requestNotificationPermission()
    }

    func signOut() async {
        await api.logout()
        Keychain.set(nil)
        api.token = nil
        me = nil; jolts = []; chats = []; messages = [:]; tasks = [:]; approvals = []; outbox = []
    }

    func completeOnboarding(_ slug: String, _ second: String?) async {
        do { _ = try await api.completeOnboarding(slug, second); await refreshAll() }
        catch { lastError = error.localizedDescription }
    }

    // MARK: sync

    func refreshAll() async {
        guard api.token != nil else { return }
        do {
            let m = try await api.me()
            me = m.user
            UserDefaults.standard.set(m.user.id, forKey: "jolts.lastUser")
            async let j = api.jolts()
            async let c = api.chats()
            async let a = api.approvals(all: true)
            jolts = try await j.jolts
            chats = try await c.chats
            approvals = try await a.approvals
            offline = false
            await flushOutbox()
            await checkNotifications()
            persist()
        } catch let e as APIError {
            if e.isOffline { offline = true }
            else if e.status == 401 { await signOut() }
            else { lastError = e.message }
        } catch { lastError = error.localizedDescription }
    }

    func loadMessages(_ chatId: String) async {
        do {
            let r = try await api.messages(chatId)
            let queued = outbox.filter { $0.chatId == chatId }.map(localMessage)
            messages[chatId] = r.messages + queued
            tasks[chatId] = r.tasks
            if let i = chats.firstIndex(where: { $0.id == chatId }) { chats[i] = r.chat }
            offline = false
            persist()
        } catch let e as APIError where e.isOffline {
            offline = true
        } catch { lastError = error.localizedDescription }
    }

    func send(chatId: String, content: String, effort: Effort, joltId: String?) async {
        let q = QueuedMessage(id: "local-\(UUID().uuidString)", chatId: chatId, content: content, effort: effort, joltId: joltId, createdAt: Date().timeIntervalSince1970 * 1000)
        messages[chatId, default: []].append(localMessage(q))
        do {
            let r = try await api.send(chatId, content: content, effort: effort, joltId: joltId)
            messages[chatId]?.removeAll { $0.id == q.id }
            messages[chatId, default: []].append(r.message)
            if let err = r.error { lastError = err }
            await loadMessages(chatId)
        } catch let e as APIError where e.isOffline {
            offline = true
            outbox.append(q)
            persist()
        } catch {
            messages[chatId]?.removeAll { $0.id == q.id }
            lastError = error.localizedDescription
        }
    }

    private func localMessage(_ q: QueuedMessage) -> Message {
        Message(id: q.id, chatId: q.chatId, fromType: "user", content: q.content, kind: "text", meta: ["effort": .string(q.effort.rawValue)], createdAt: q.createdAt, pending: true)
    }

    func flushOutbox() async {
        while let q = outbox.first {
            do {
                _ = try await api.send(q.chatId, content: q.content, effort: q.effort, joltId: q.joltId)
                outbox.removeFirst()
                messages[q.chatId]?.removeAll { $0.id == q.id }
            } catch let e as APIError where e.isOffline {
                offline = true
                return
            } catch {
                // Server refused it (e.g. quota). Drop it and say why rather than retrying forever.
                outbox.removeFirst()
                messages[q.chatId]?.removeAll { $0.id == q.id }
                lastError = "A queued message wasn't sent: \(error.localizedDescription)"
            }
        }
        persist()
    }

    func decide(_ approval: ApprovalView, _ decision: String) async {
        do {
            let r = try await api.decide(approval.id, decision)
            if let i = approvals.firstIndex(where: { $0.id == approval.id }) { approvals[i] = r.approval }
            await refreshAll()
        } catch { lastError = error.localizedDescription }
    }

    func openChat(with joltIds: [String], group: Bool) async -> ChatSummary? {
        if !group, let existing = chats.first(where: { !$0.isGroup && $0.joltIds == joltIds }) { return existing }
        do {
            let r = try await api.createChat(kind: group ? "group" : "dm", joltIds: joltIds)
            await refreshAll()
            return r.chat
        } catch { lastError = error.localizedDescription; return nil }
    }

    func persist() {
        guard let me else { return }
        var snap = OfflineSnapshot()
        snap.me = me; snap.config = config; snap.jolts = jolts; snap.chats = chats
        snap.messages = messages.mapValues { Array($0.filter { $0.pending != true }.suffix(200)) }
        snap.tasks = tasks; snap.approvals = approvals; snap.outbox = outbox
        snap.seenNotificationIds = Array(seenNotificationIds.suffix(300))
        DiskCache.save(snap, key: me.id)
    }

    private func apply(snapshot s: OfflineSnapshot) {
        me = s.me; config = s.config ?? config; jolts = s.jolts; chats = s.chats; messages = s.messages
        tasks = s.tasks; approvals = s.approvals; outbox = s.outbox
        seenNotificationIds = Set(s.seenNotificationIds)
        for q in outbox { messages[q.chatId, default: []].append(localMessage(q)) }
    }

    // MARK: polling + local notifications
    // Remote push needs a paid Apple Developer account, so the app polls while open
    // (and in iOS background refresh windows) and raises local notifications.

    func startPolling() {
        pollTask?.cancel()
        pollTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 6_000_000_000)
                guard let self, self.signedIn else { continue }
                await self.refreshAll()
            }
        }
    }

    func requestNotificationPermission() async {
        _ = try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge])
    }

    func checkNotifications() async {
        guard let list = try? await api.notifications().notifications else { return }
        let firstRun = seenNotificationIds.isEmpty
        for n in list where !n.read && !seenNotificationIds.contains(n.id) {
            seenNotificationIds.insert(n.id)
            if firstRun { continue } // don't flood on first launch
            let content = UNMutableNotificationContent()
            content.title = n.title
            content.body = n.body
            content.sound = .default
            try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: n.id, content: content, trigger: nil))
        }
        for n in list { seenNotificationIds.insert(n.id) }
    }
}

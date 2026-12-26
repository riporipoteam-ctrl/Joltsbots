import Foundation
import Security

struct APIError: LocalizedError {
    var status: Int
    var message: String
    var errorDescription: String? { message }
    var isOffline: Bool { status == -1 }
}

/// Session token lives in the Keychain, never in UserDefaults or source.
enum Keychain {
    private static let service = "app.jolts.ios.session"
    static func get() -> String? {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service,
                                kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }
    static func set(_ token: String?) {
        let base: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service]
        SecItemDelete(base as CFDictionary)
        guard let token, !token.isEmpty else { return }
        var add = base
        add[kSecValueData as String] = Data(token.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(add as CFDictionary, nil)
    }
}

struct Empty: Codable {}
struct ServerError: Decodable { var error: String? }
struct OK: Codable { var ok: Bool? }

final class APIClient {
    static let defaultBaseURL = "https://riponoob-jolts.hf.space"
    static let baseURLKey = "jolts.baseURL"

    var baseURL: URL {
        let s = UserDefaults.standard.string(forKey: Self.baseURLKey) ?? Self.defaultBaseURL
        return URL(string: s.trimmingCharacters(in: .whitespacesAndNewlines)) ?? URL(string: Self.defaultBaseURL)!
    }
    var token: String?

    private let session: URLSession = {
        let c = URLSessionConfiguration.default
        c.timeoutIntervalForRequest = 30
        c.waitsForConnectivity = false
        return URLSession(configuration: c)
    }()
    private let decoder = JSONDecoder()
    private let encoder = JSONEncoder()

    func url(_ path: String) -> URL {
        URL(string: path, relativeTo: baseURL)?.absoluteURL ?? baseURL
    }

    func request<T: Decodable>(_ path: String, method: String = "GET", body: (any Encodable)? = nil, as: T.Type = T.self) async throws -> T {
        var req = URLRequest(url: url(path))
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = try encoder.encode(AnyEncodable(body))
        }
        let data: Data
        let resp: URLResponse
        do {
            (data, resp) = try await session.data(for: req)
        } catch {
            throw APIError(status: -1, message: "Can't reach the server. You're offline or the server is asleep.")
        }
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let msg = (try? decoder.decode(ServerError.self, from: data))?.error ?? "Request failed (\(status))"
            throw APIError(status: status, message: msg)
        }
        if T.self == Empty.self { return Empty() as! T }
        do { return try decoder.decode(T.self, from: data) }
        catch { throw APIError(status: status, message: "Unexpected server response: \(error.localizedDescription)") }
    }

    func rawData(_ path: String) async throws -> Data {
        var req = URLRequest(url: url(path))
        if let token { req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        let (data, resp) = try await session.data(for: req)
        guard let http = resp as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw APIError(status: (resp as? HTTPURLResponse)?.statusCode ?? 0, message: "Download failed")
        }
        return data
    }
}

private struct AnyEncodable: Encodable {
    let value: any Encodable
    init(_ v: any Encodable) { value = v }
    func encode(to encoder: Encoder) throws { try value.encode(to: encoder) }
}

// MARK: - Endpoints (same paths as web/src/lib/api.ts)

struct AuthResponse: Codable { var token: String; var user: Me }
struct MeResponse: Codable { var user: Me; var pendingInvites: Int? }
struct JoltsResponse: Codable { var jolts: [Jolt]; var mainJoltId: String?; var tier: Tier?; var limits: TierLimits? }
struct JoltResponse: Codable { var jolt: Jolt }
struct ChatsResponse: Codable { var chats: [ChatSummary] }
struct ChatResponse: Codable { var chat: ChatSummary }
struct MessagesResponse: Codable { var chat: ChatSummary; var messages: [Message]; var tasks: [TaskView] }
struct SendResponse: Codable { var message: Message; var task: TaskView?; var error: String? }
struct BroadcastResponse: Codable { var taskIds: [String]; var failures: [String] }
struct TasksResponse: Codable { var tasks: [TaskView] }
struct ApprovalsResponse: Codable { var approvals: [ApprovalView] }
struct ApprovalResponse: Codable { var approval: ApprovalView }
struct RoutinesResponse: Codable { var routines: [RoutineView]; var limits: TierLimits? }
struct RoutineResponse: Codable { var routine: RoutineView }
struct ConnectorsResponse: Codable { var catalogue: [ConnectorDef]; var installs: [ConnectorInstall]; var oauthReady: Bool? }
struct InstallConnectorResponse: Codable { var install: ConnectorInstall; var note: String? }
struct SkillsResponse: Codable { var skills: [SkillRec]; var categories: [String] }
struct InstallSkillResponse: Codable { var ok: Bool?; var result: String? }
struct FilesResponse: Codable { var files: [FileView] }
struct FileResponse: Codable { var file: FileView; var text: String? }
struct OnboardingResponse: Codable { var mainJolt: Jolt; var specialists: [Jolt]; var bonusCredits: Double? }
struct AvatarResponse: Codable { var avatar: AvatarSpec }
struct NotificationsResponse: Codable { var notifications: [NotificationItem] }
struct ClaimResponse: Codable { var credits: Double; var amount: Double }
struct RedeemResponse: Codable { var ok: Bool?; var days: Double?; var cost: Double?; var credits: Double? }
struct HealthResponse: Codable { var ok: Bool? }

extension APIClient {
    func config() async throws -> PublicConfig { try await request("/api/public/config") }
    func health() async throws -> HealthResponse { try await request("/api/health") }

    func signup(email: String, name: String, password: String, inviteCode: String?) async throws -> AuthResponse {
        struct B: Encodable { var email, name, password: String; var inviteCode: String?; var acceptTerms = true }
        return try await request("/api/auth/signup", method: "POST", body: B(email: email, name: name, password: password, inviteCode: inviteCode))
    }
    func login(email: String, password: String) async throws -> AuthResponse {
        try await request("/api/auth/login", method: "POST", body: ["email": email, "password": password])
    }
    func logout() async { _ = try? await request("/api/auth/logout", method: "POST", as: OK.self) }
    func me() async throws -> MeResponse { try await request("/api/auth/me") }
    func forgot(email: String) async throws -> OK { try await request("/api/auth/password/forgot", method: "POST", body: ["email": email]) }

    func completeOnboarding(_ slug: String, _ second: String?) async throws -> OnboardingResponse {
        struct B: Encodable { var specialistSlug: String; var secondSpecialistSlug: String? }
        return try await request("/api/onboarding/complete", method: "POST", body: B(specialistSlug: slug, secondSpecialistSlug: second))
    }

    func jolts() async throws -> JoltsResponse { try await request("/api/jolts") }
    func createJolt(templateSlug: String) async throws -> JoltResponse { try await request("/api/jolts", method: "POST", body: ["templateSlug": templateSlug]) }
    func updateJoltEffort(_ id: String, _ e: Effort) async throws -> JoltResponse { try await request("/api/jolts/\(id)", method: "PATCH", body: ["effortDefault": e.rawValue]) }
    func updateAvatar(_ id: String, _ a: AvatarSpec) async throws -> JoltResponse {
        struct B: Encodable { var avatar: AvatarSpec }
        return try await request("/api/jolts/\(id)", method: "PATCH", body: B(avatar: a))
    }
    func regenerateAvatar(_ id: String) async throws -> AvatarResponse { try await request("/api/jolts/\(id)/avatar/regenerate", method: "POST") }

    func chats() async throws -> ChatsResponse { try await request("/api/chats") }
    func createChat(kind: String, joltIds: [String]) async throws -> ChatResponse {
        struct B: Encodable { var kind: String; var joltIds: [String] }
        return try await request("/api/chats", method: "POST", body: B(kind: kind, joltIds: joltIds))
    }
    func messages(_ chatId: String) async throws -> MessagesResponse { try await request("/api/chats/\(chatId)/messages?since=0") }
    func send(_ chatId: String, content: String, effort: Effort, joltId: String?) async throws -> SendResponse {
        struct B: Encodable { var content: String; var effort: Effort; var joltId: String? }
        return try await request("/api/chats/\(chatId)/messages", method: "POST", body: B(content: content, effort: effort, joltId: joltId))
    }

    func tasks(joltId: String? = nil) async throws -> TasksResponse {
        try await request("/api/tasks" + (joltId.map { "?joltId=\($0)" } ?? ""))
    }
    func cancelTask(_ id: String) async throws -> OK { try await request("/api/tasks/\(id)/cancel", method: "POST") }

    func approvals(all: Bool = false) async throws -> ApprovalsResponse { try await request("/api/approvals" + (all ? "?all=1" : "")) }
    func decide(_ id: String, _ decision: String) async throws -> ApprovalResponse {
        try await request("/api/approvals/\(id)/decide", method: "POST", body: ["decision": decision])
    }

    func routines() async throws -> RoutinesResponse { try await request("/api/routines") }
    func createRoutine(joltId: String, name: String, schedule: String, prompt: String) async throws -> RoutineResponse {
        struct B: Encodable { var joltId, name, schedule, prompt: String; var trigger = "manual" }
        return try await request("/api/routines", method: "POST", body: B(joltId: joltId, name: name, schedule: schedule, prompt: prompt))
    }
    func setRoutineEnabled(_ id: String, _ on: Bool) async throws -> RoutineResponse { try await request("/api/routines/\(id)", method: "PATCH", body: ["enabled": on]) }
    func runRoutine(_ id: String) async throws -> Empty { try await request("/api/routines/\(id)/run", method: "POST") }
    func deleteRoutine(_ id: String) async throws -> OK { try await request("/api/routines/\(id)", method: "DELETE") }

    func connectors() async throws -> ConnectorsResponse { try await request("/api/connectors") }
    func installConnector(_ connectorId: String, joltId: String) async throws -> InstallConnectorResponse {
        try await request("/api/connectors/install", method: "POST", body: ["connectorId": connectorId, "joltId": joltId])
    }
    func revokeConnector(_ id: String) async throws -> OK { try await request("/api/connectors/\(id)/revoke", method: "POST") }
    func skills() async throws -> SkillsResponse { try await request("/api/skills") }
    func installSkill(_ id: String, joltId: String, target: String) async throws -> InstallSkillResponse {
        try await request("/api/skills/\(id)/install", method: "POST", body: ["joltId": joltId, "target": target])
    }

    func files(joltId: String) async throws -> FilesResponse { try await request("/api/files?joltId=\(joltId)") }
    func uploadFile(joltId: String, name: String, mime: String, data: Data) async throws -> FileResponse {
        struct B: Encodable { var joltId, name, mime, dataBase64: String; var kind = "image" }
        return try await request("/api/files", method: "POST", body: B(joltId: joltId, name: name, mime: mime, dataBase64: data.base64EncodedString()))
    }

    func usage() async throws -> UsageResponse { try await request("/api/usage") }
    func invites() async throws -> InvitesResponse { try await request("/api/invites") }
    func claimDaily() async throws -> ClaimResponse { try await request("/api/credits/daily", method: "POST") }
    func redeemS2(days: Int) async throws -> RedeemResponse { try await request("/api/credits/s2", method: "POST", body: ["days": days]) }
    func notifications() async throws -> NotificationsResponse { try await request("/api/notifications") }
}

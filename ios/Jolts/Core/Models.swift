import Foundation

// Mirrors web/src/lib/api.ts. Fields are optional or defaulted so a newer server
// adding or omitting a field never breaks decoding on an older app build.

enum Effort: String, Codable, CaseIterable, Identifiable {
    case low, medium, high, max
    var id: String { rawValue }
    var label: String {
        switch self {
        case .low: return "Low"
        case .medium: return "Medium"
        case .high: return "High"
        case .max: return "Max"
        }
    }
    var index: Int { Effort.allCases.firstIndex(of: self) ?? 1 }
}

enum Tier: String, Codable { case s1, s2 }

/// Arbitrary JSON (message meta, task args).
enum JSONValue: Codable, Hashable {
    case string(String), number(Double), bool(Bool), array([JSONValue]), object([String: JSONValue]), null

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let b = try? c.decode(Bool.self) { self = .bool(b) }
        else if let n = try? c.decode(Double.self) { self = .number(n) }
        else if let s = try? c.decode(String.self) { self = .string(s) }
        else if let a = try? c.decode([JSONValue].self) { self = .array(a) }
        else if let o = try? c.decode([String: JSONValue].self) { self = .object(o) }
        else { self = .null }
    }
    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let s): try c.encode(s)
        case .number(let n): try c.encode(n)
        case .bool(let b): try c.encode(b)
        case .array(let a): try c.encode(a)
        case .object(let o): try c.encode(o)
        case .null: try c.encodeNil()
        }
    }
    var stringValue: String? {
        switch self {
        case .string(let s): return s
        case .number(let n): return n == n.rounded() ? String(Int(n)) : String(n)
        case .bool(let b): return b ? "true" : "false"
        case .array(let a): return a.compactMap { $0.stringValue }.joined(separator: ", ")
        default: return nil
        }
    }
}

struct AvatarSpec: Codable, Hashable {
    var type: String? = "character"
    var character: Int? = 0
    var color: String? = "#7C5CFF"
    var accent: String? = "#38BDF8"
    var accessory: String? = "none"
    var seed: Double? = nil
    var fileId: String? = nil

    static let characters = ["bloop", "mochi", "pixel", "nori", "sunny", "pip", "bean", "luna", "ziggy", "coco", "fizz", "omi"]
    static let colors = ["#7C5CFF", "#4F8BFF", "#2ED3B7", "#FF7A59", "#FFB84D", "#FF5C8A", "#9BE564", "#B57BFF", "#38BDF8", "#F472B6", "#FACC15", "#34D399"]
    static let accessories = ["none", "antenna", "halo", "glasses", "headphones", "crown", "sparkle", "bow"]
}

struct UserSettings: Codable, Hashable {
    var onboarded: Bool? = false
    var defaultEffort: Effort? = .medium
    var notifications: Bool? = true
    var autoApprove: [String: Bool]? = [:]
}

struct Me: Codable, Hashable {
    var id: String
    var email: String
    var name: String
    var isAdmin: Bool? = false
    var s2Until: Double? = 0
    var s2Active: Bool? = false
    var tier: Tier? = .s1
    var credits: Double? = 0
    var inviteCode: String? = ""
    var mainJoltId: String? = nil
    var settings: UserSettings? = nil
}

struct JoltComputer: Codable, Hashable {
    var state: String? = "sleeping"
    var currentUrl: String? = ""
    var tabs: [Tab]? = []
    var lastActiveAt: Double? = 0
    var sessionCount: Double? = 0
    struct Tab: Codable, Hashable { var id: String; var url: String; var title: String }
}

struct Jolt: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var role: String? = ""
    var instructions: String? = ""
    var personality: String? = ""
    var tier: Tier? = .s1
    var effortDefault: Effort? = .medium
    var avatar: AvatarSpec? = nil
    var isMain: Bool? = false
    var pinned: Bool? = false
    var color: String? = nil
    var status: String? = "idle"
    var statusNote: String? = ""
    var skills: [String]? = []
    var connectors: [String]? = []
    var computer: JoltComputer? = nil
}

struct ChatJolt: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var avatar: AvatarSpec? = nil
    var status: String? = "idle"
    var isMain: Bool? = false
    var role: String? = ""
    var tier: Tier? = .s1
}

struct ChatSummary: Codable, Hashable, Identifiable {
    var id: String
    var kind: String
    var title: String
    var pinned: Bool? = false
    var joltIds: [String]
    var jolts: [ChatJolt]? = []
    var preview: String? = ""
    var updatedAt: Double? = 0
    var pendingApprovals: Int? = 0
    var isGroup: Bool { kind == "group" }
}

struct FileRef: Codable, Hashable { var id: String; var name: String; var mime: String }

struct Message: Codable, Hashable, Identifiable {
    var id: String
    var chatId: String
    var fromType: String
    var fromJoltId: String? = nil
    var fromName: String? = nil
    var fromAvatar: AvatarSpec? = nil
    var toName: String? = nil
    var content: String
    var kind: String? = "text"
    var meta: [String: JSONValue]? = nil
    var file: FileRef? = nil
    var createdAt: Double
    /// Local-only: queued while offline, not yet accepted by the server.
    var pending: Bool? = nil
}

struct TaskProgress: Codable, Hashable { var step: Int? = 0; var total: Int? = 0; var label: String? = "" }
struct TaskActivity: Codable, Hashable { var at: Double; var text: String; var kind: String? = nil }

struct TaskView: Codable, Hashable, Identifiable {
    var id: String
    var joltId: String
    var chatId: String? = nil
    var title: String
    var status: String
    var effort: Effort? = .medium
    var tier: Tier? = .s1
    var progress: TaskProgress? = nil
    var activity: [TaskActivity]? = []
    var result: String? = nil
    var error: String? = nil
    var modelUsed: String? = nil
    var fallbacks: [String]? = nil
    var createdAt: Double
    var endedAt: Double? = nil
    var approvalId: String? = nil
}

struct ApprovalView: Codable, Hashable, Identifiable {
    var id: String
    var joltId: String
    var joltName: String? = nil
    var joltAvatar: AvatarSpec? = nil
    var taskId: String? = nil
    var kind: String
    var title: String
    var detail: String
    var scopeNote: String? = nil
    var status: String
    var createdAt: Double
    var expiresAt: Double
    var result: String? = nil
}

struct RoutineRun: Codable, Hashable, Identifiable {
    var id: String; var at: Double; var status: String
    var model: String? = nil; var seconds: Double? = nil; var summary: String? = nil; var error: String? = nil
}

struct RoutineView: Codable, Hashable, Identifiable {
    var id: String
    var joltId: String
    var joltName: String? = nil
    var joltAvatar: AvatarSpec? = nil
    var name: String
    var schedule: String
    var trigger: String
    var prompt: String
    var enabled: Bool
    var lastRunAt: Double? = nil
    var nextRunAt: Double? = nil
    var runs: [RoutineRun]? = []
}

struct ConnectorDef: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var category: String
    var summary: String
    var auth: String
    var authHint: String? = nil
    var scopes: [String]? = []
    var actions: [String]? = []
}

struct ConnectorInstall: Codable, Hashable, Identifiable {
    var id: String
    var joltId: String
    var joltName: String? = nil
    var connectorId: String
    var name: String
    var status: String
    var scopes: [String]? = []
    var accountLabel: String? = ""
    var auth: String
    var authHint: String? = nil
}

struct SkillRec: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var category: String
    var summary: String
    var permissions: [String]? = []
    var safety: String? = ""
    var builtin: Bool? = false
    var installs: Double? = 0
    struct InstalledFor: Codable, Hashable { var joltId: String; var enabled: Bool }
    var installedFor: [InstalledFor]? = []
}

struct FileView: Codable, Hashable, Identifiable {
    var id: String
    var joltId: String
    var name: String
    var mime: String
    var size: Double
    var kind: String? = ""
    var createdAt: Double
    var published: Bool? = false
    var url: String
}

struct TierLimits: Codable, Hashable {
    var label: String? = ""
    var modelName: String? = ""
    var jolts: Int? = 0
    var parallelTasks: Int? = 0
    var browsers: Int? = 0
    var routines: Int? = 0
    var connectors: Int? = 0
    var memoryItems: Int? = 0
    var dailyRequests: Int? = 0
    var allowMaxEffort: Bool? = false
}

struct EffortInfo: Codable, Hashable {
    var label: String? = nil
    var description: String? = nil
    var credits: Double? = nil
    var steps: Double? = nil
    var thinking: String? = nil
}

struct Economy: Codable, Hashable {
    var inviteRewardDays: Double? = 0
    var invitesPerReward: Double? = 0
    var creditsPerS2Day: Double? = 0
    var dailyCreditReward: Double? = 0
    var signupCredits: Double? = 0
}

struct TemplateInfo: Codable, Hashable, Identifiable {
    var slug: String
    var name: String
    var role: String
    var description: String
    var avatar: AvatarSpec? = nil
    var badge: String? = nil
    var id: String { slug }
}

struct PublicConfig: Codable, Hashable {
    var announcement: String? = ""
    var signupsOpen: Bool? = true
    var maintenance: Bool? = false
    var economy: Economy? = nil
    var limits: [String: TierLimits]? = [:]
    var templates: [TemplateInfo]? = []
    var browserReady: Bool? = false
    var providersReady: [String: Bool]? = [:]
    var effortInfo: [String: EffortInfo]? = nil
}

struct CreditEntry: Codable, Hashable, Identifiable { var id: String; var delta: Double; var reason: String; var balance: Double; var at: Double }
struct InviteEntry: Codable, Hashable, Identifiable { var id: String; var status: String; var invitedName: String? = nil; var createdAt: Double; var reason: String? = nil }

struct InvitesResponse: Codable {
    var inviteCode: String
    var invites: [InviteEntry]
    var economy: Economy?
    var s2Until: Double?
    var credits: Double
    var creditHistory: [CreditEntry]
    var inviteUrl: String
    var dailyRewardAvailable: Bool
}

struct UsageResponse: Codable {
    var tier: Tier?
    var limits: TierLimits?
    var usedToday: Double?
    var remainingToday: Double?
    var s2Active: Bool?
    var s2Until: Double?
    var credits: Double?
    var invites: Double?
    var queueDepth: Double?
}

struct NotificationItem: Codable, Hashable, Identifiable { var id: String; var title: String; var body: String; var kind: String; var read: Bool; var at: Double }

extension Double {
    var asDate: Date { Date(timeIntervalSince1970: self / 1000) }
}

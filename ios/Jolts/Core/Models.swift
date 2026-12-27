import Foundation
import SwiftUI

/// Arbitrary JSON kept in message meta (e.g. which model answered).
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
    var color: String? = "#6C4CF5"
    var accent: String? = "#38BDF8"
    var accessory: String? = "none"
    var seed: Double? = nil

    static let characters = ["bloop", "mochi", "pixel", "nori", "sunny", "pip", "bean", "luna", "ziggy", "coco", "fizz", "omi"]
    static let colors = ["#6C4CF5", "#4F8BFF", "#2ED3B7", "#FF7A59", "#FFB84D", "#FF5C8A", "#9BE564", "#B57BFF", "#38BDF8", "#F472B6", "#FACC15", "#34D399"]
    static let accessories = ["none", "antenna", "halo", "glasses", "headphones", "crown", "sparkle", "bow"]

    static func random() -> AvatarSpec {
        AvatarSpec(
            type: "character",
            character: Int.random(in: 0..<characters.count),
            color: colors.randomElement() ?? "#6C4CF5",
            accent: colors.randomElement() ?? "#38BDF8",
            accessory: accessories.randomElement() ?? "none",
            seed: Double(Int.random(in: 0..<1_000_000_000))
        )
    }
}

struct Me: Codable, Hashable {
    var id: String
    var email: String
    var name: String
    var createdAt: Double? = nil
    var mainJoltId: String? = nil
    // S1/S2 economy. Everything is optional so older profiles still decode.
    var credits: Int? = nil
    var s2Until: Double? = nil          // epoch ms; S2 is active while this is in the future
    var inviteCode: String? = nil
    var invitedBy: String? = nil
    var inviteCount: Int? = nil
    var dailyRewardOn: String? = nil    // yyyy-MM-dd of the last claimed daily reward
    var defaultEffort: String? = nil     // low | medium | high | max, the owner's preferred default
}

struct Jolt: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var role: String? = ""
    var instructions: String? = ""
    var personality: String? = ""
    var avatar: AvatarSpec? = nil
    var isMain: Bool? = false
    var createdAt: Double? = nil
    var updatedAt: Double? = nil
    var tier: String? = nil            // "s1" Hydrogen (free) or "s2" Helium (invites / credits)
    var effortDefault: String? = nil   // low | medium | high | max
    var pinned: Bool? = nil
}

struct ChatJolt: Codable, Hashable, Identifiable {
    var id: String
    var name: String
    var avatar: AvatarSpec? = nil
    var isMain: Bool? = false
    var role: String? = ""

    init(jolt: Jolt) {
        id = jolt.id
        name = jolt.name
        avatar = jolt.avatar
        isMain = jolt.isMain
        role = jolt.role
    }
}

struct ChatSummary: Codable, Hashable, Identifiable {
    var id: String
    var kind: String
    var title: String
    var joltIds: [String]
    var jolts: [ChatJolt]? = []
    var preview: String? = ""
    var updatedAt: Double? = 0
    var pinned: Bool? = nil
    var isGroup: Bool { kind == "group" }
}

struct Message: Codable, Hashable, Identifiable {
    var id: String
    var chatId: String
    var fromType: String
    var fromJoltId: String? = nil
    var fromName: String? = nil
    var fromAvatar: AvatarSpec? = nil
    var content: String
    var kind: String? = "text"
    var meta: [String: JSONValue]? = nil
    var createdAt: Double
}

/// A starter persona offered when you add a jolt. Defined in the app, so no server is needed.
struct JoltTemplate: Identifiable, Hashable {
    var id: String
    var name: String
    var role: String
    var description: String
    var instructions: String
    var personality: String
    var avatar: AvatarSpec
    var isMain: Bool = false

    var jolt: Jolt {
        Jolt(id: Backend.newId(), name: name, role: role, instructions: instructions, personality: personality,
             avatar: avatar, isMain: isMain, createdAt: Backend.nowMs(), updatedAt: Backend.nowMs(),
             tier: "s1", effortDefault: "medium", pinned: false)
    }

    static let chiefOfStaff = JoltTemplate(
        id: "chief-of-staff", name: "Chief of Staff", role: "Main jolt · plans and splits work",
        description: "Your main jolt. It takes big requests, splits them into steps and reports back as one answer.",
        instructions: "You are the user's main jolt. Break big requests into clear steps. Plan first, then answer in one clean summary. Point out risks and what you could not verify.",
        personality: "Calm, organised, direct.",
        avatar: AvatarSpec(type: "character", character: 8, color: "#6C4CF5", accent: "#FACC15", accessory: "crown", seed: 7),
        isMain: true
    )

    static let researcher = JoltTemplate(
        id: "researcher", name: "Researcher", role: "Finds and checks facts",
        description: "Digs into a topic, compares sources and gives you a short, clear brief.",
        instructions: "Research the topic the user gives you. Give a structured brief: key facts, open questions and what still needs checking. Never invent sources or links.",
        personality: "Curious, careful, thorough.",
        avatar: AvatarSpec(type: "character", character: 5, color: "#38BDF8", accent: "#6C4CF5", accessory: "glasses", seed: 21)
    )

    static let inboxManager = JoltTemplate(
        id: "inbox-manager", name: "Inbox Manager", role: "Sorts mail and drafts replies",
        description: "Turns a messy inbox into a short list of what matters and drafts replies for you.",
        instructions: "Read what the user pastes from their inbox. Sort it into urgent, reply-needed and ignore. Draft short replies when asked.",
        personality: "Warm, concise, practical.",
        avatar: AvatarSpec(type: "character", character: 2, color: "#2ED3B7", accent: "#FFB84D", accessory: "sparkle", seed: 33)
    )

    static let siteBuilder = JoltTemplate(
        id: "site-builder", name: "Site Builder", role: "Writes pages and small web apps",
        description: "Writes clean HTML, CSS and JavaScript for a page or a small web app.",
        instructions: "Write complete, runnable HTML/CSS/JS in one file when you can. Keep the code short and explain how to open it.",
        personality: "Playful, exact, fast.",
        avatar: AvatarSpec(type: "character", character: 0, color: "#FF7A59", accent: "#38BDF8", accessory: "headphones", seed: 44)
    )

    static let meetingRecap = JoltTemplate(
        id: "meeting-recap", name: "Meeting Recap", role: "Turns notes into decisions and tasks",
        description: "Takes raw meeting notes and gives you decisions, owners and next steps.",
        instructions: "Summarise the notes into: decisions, action items with owners and dates, and open questions. Keep it short.",
        personality: "Neat, neutral, reliable.",
        avatar: AvatarSpec(type: "character", character: 9, color: "#B57BFF", accent: "#9BE564", accessory: "halo", seed: 55)
    )

    static let all: [JoltTemplate] = [chiefOfStaff, researcher, inboxManager, siteBuilder, meetingRecap]
    /// Templates you can add; the main jolt is created automatically at sign-up.
    static let gallery: [JoltTemplate] = all.filter { !$0.isMain }
}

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
    static let colors = ["#FF4D6D", "#FF9F1C", "#2EC4B6", "#3A86FF", "#9B5DE5", "#F15BB5", "#22C55E", "#111111"]
    static let accessories = ["none", "antenna", "halo", "glasses", "headphones", "crown", "sparkle", "bow"]

    static func random() -> AvatarSpec {
        AvatarSpec(
            type: "character",
            character: Int.random(in: 0..<characters.count),
            color: colors.randomElement() ?? "#3A86FF",
            accent: colors.randomElement() ?? "#FF9F1C",
            accessory: "none",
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
    var memory: String? = nil
    var rules: String? = nil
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
             avatar: avatar, isMain: isMain, createdAt: Backend.nowMs(), updatedAt: Backend.nowMs())
    }

    static let chiefOfStaff = JoltTemplate(
        id: "chief-of-staff", name: "Chief of Staff", role: "Plans, prioritizes and coordinates",
        description: "Turns messy requests into a clear plan, splits the work and gives you one clean answer.",
        instructions: "You are the user's main teammate. Give crisp, structured answers. Lead with the answer or plan, use short numbered steps when useful, and finish with the next action. Be honest about anything you cannot verify or execute.",
        personality: "Calm, sharp, direct.",
        avatar: AvatarSpec(type: "character", character: 0, color: "#111111", accent: "#FFFFFF", accessory: "none", seed: 7),
        isMain: true
    )

    static let researcher = JoltTemplate(
        id: "researcher", name: "Researcher", role: "Finds angles and checks facts",
        description: "Breaks down topics, compares options and turns information into a clear brief.",
        instructions: "Give concise, well-structured briefs. Separate known facts from assumptions. Never invent sources, URLs or statistics; say plainly when you cannot verify something.",
        personality: "Curious, careful, clear.",
        avatar: AvatarSpec(type: "character", character: 1, color: "#2EC4B6", accent: "#111111", accessory: "none", seed: 21)
    )

    static let inboxManager = JoltTemplate(
        id: "inbox-manager", name: "Inbox Manager", role: "Sorts messages and drafts replies",
        description: "Prioritizes pasted emails or messages and drafts short replies in your voice.",
        instructions: "Sort pasted messages into Urgent, Needs a reply and Can wait. Draft natural, concise replies that sound human, never stiff corporate filler.",
        personality: "Warm, crisp, practical.",
        avatar: AvatarSpec(type: "character", character: 3, color: "#FF9F1C", accent: "#111111", accessory: "none", seed: 33)
    )

    static let siteBuilder = JoltTemplate(
        id: "site-builder", name: "Site Builder", role: "Builds web pages and code",
        description: "Writes clean HTML, CSS, JavaScript and UI components you can run right away.",
        instructions: "Write complete, runnable code in fenced blocks. Prefer simple modern solutions without heavy dependencies, and explain briefly how to run the result.",
        personality: "Playful, exact, fast.",
        avatar: AvatarSpec(type: "character", character: 2, color: "#3A86FF", accent: "#FFFFFF", accessory: "none", seed: 44)
    )

    static let meetingRecap = JoltTemplate(
        id: "meeting-recap", name: "Meeting Recap", role: "Decisions, owners and next steps",
        description: "Turns raw notes into decisions, action items and open questions.",
        instructions: "Extract Decisions, Action items (with owner and due date when stated) and Open questions. Keep everything scannable and short.",
        personality: "Neat, neutral, reliable.",
        avatar: AvatarSpec(type: "character", character: 4, color: "#F15BB5", accent: "#FFFFFF", accessory: "none", seed: 55)
    )

    static let writer = JoltTemplate(
        id: "writer", name: "Writer", role: "Drafts posts, emails and docs",
        description: "Writes punchy drafts in your voice and rewrites anything that sounds clunky.",
        instructions: "Write natural, specific prose with zero clichés or corporate buzzwords. Match the user's tone, keep sentences tight, and offer one strong draft instead of hedging.",
        personality: "Witty, sharp, economical.",
        avatar: AvatarSpec(type: "character", character: 5, color: "#22C55E", accent: "#FFFFFF", accessory: "none", seed: 61)
    )

    static let salesBot = JoltTemplate(
        id: "sales-bot", name: "Outbound Bot", role: "Research angles and outreach drafts",
        description: "Plans outreach, writes personalized openers and preps follow-up sequences.",
        instructions: "Create personalized outreach based only on details the user provides. Write short, specific openers with clear calls to action and never fabricate facts about prospects.",
        personality: "Confident, concise, respectful.",
        avatar: AvatarSpec(type: "character", character: 6, color: "#9B5DE5", accent: "#FFFFFF", accessory: "none", seed: 77)
    )

    static let all: [JoltTemplate] = [chiefOfStaff, researcher, inboxManager, siteBuilder, meetingRecap, writer, salesBot]
    /// Templates you can add; the main jolt is created automatically at sign-up.
    static let gallery: [JoltTemplate] = all.filter { !$0.isMain }
}

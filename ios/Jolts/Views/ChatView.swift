import SwiftUI

struct ChatView: View {
    var chatId: String
    @EnvironmentObject private var store: AppStore
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var draft = ""
    @State private var effort: Effort = .medium
    @State private var target: String? = nil
    @State private var showDetail = false
    @FocusState private var focused: Bool

    private var chat: ChatSummary? { store.chats.first { $0.id == chatId } }
    private var msgs: [Message] { store.messages[chatId] ?? [] }
    private var activeTasks: [TaskView] { (store.tasks[chatId] ?? []).filter { ["queued", "working", "needs_approval", "blocked"].contains($0.status) } }
    private var chatApprovals: [ApprovalView] {
        let ids = Set(chat?.joltIds ?? [])
        return store.pendingApprovals.filter { ids.contains($0.joltId) }
    }
    private var firstJolt: Jolt? { store.jolt(chat?.joltIds.first) }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 10) {
                    if msgs.isEmpty {
                        Text(store.offline ? "No saved messages for this chat yet." : "Say hi — hand your jolt a task.")
                            .foregroundStyle(.secondary).frame(maxWidth: .infinity).padding(.top, 40)
                    }
                    ForEach(msgs) { m in MessageBubble(message: m).id(m.id) }
                    ForEach(chatApprovals) { a in
                        ApprovalCard(approval: a).padding(12).cardSurface()
                            .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
                    }
                    ForEach(activeTasks) { t in TaskStrip(task: t) }
                    Color.clear.frame(height: 1).id("bottom")
                }
                .padding(.horizontal, 12).padding(.top, 8)
                .animation(MotionAware.spring(reduceMotion), value: chatApprovals.count)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Color.joltsBG)
            .onChange(of: msgs.count) { _, _ in
                withAnimation(MotionAware.spring(reduceMotion)) { proxy.scrollTo("bottom", anchor: .bottom) }
            }
            .onAppear { proxy.scrollTo("bottom", anchor: .bottom) }
        }
        .safeAreaInset(edge: .bottom) { composer }
        .navigationTitle(chat?.title ?? "Chat")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if let j = firstJolt, chat?.isGroup == false {
                ToolbarItem(placement: .topBarTrailing) {
                    NavigationLink(value: Route.jolt(j.id, computer: false)) {
                        AvatarView(spec: j.avatar, size: 30, status: j.status, isMain: j.isMain ?? false)
                    }
                    .accessibilityLabel("\(j.name) details")
                }
            }
        }
        .task(id: chatId) {
            effort = firstJolt?.effortDefault ?? store.me?.settings?.defaultEffort ?? .medium
            while !Task.isCancelled {
                await store.loadMessages(chatId)
                try? await Task.sleep(nanoseconds: activeTasks.isEmpty ? 5_000_000_000 : 2_000_000_000)
            }
        }
    }

    private var composer: some View {
        VStack(spacing: 8) {
            EffortSlider(effort: $effort)
            if chat?.isGroup == true {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack {
                        targetChip(nil, "Everyone")
                        ForEach(chat?.jolts ?? []) { j in targetChip(j.id, j.name) }
                    }
                }
            }
            HStack(alignment: .bottom, spacing: 8) {
                // Dictation: the system keyboard's mic button works in this field.
                TextField(chat?.isGroup == true ? "Message the group…" : "Message \(firstJolt?.name ?? "jolt")…", text: $draft, axis: .vertical)
                    .lineLimit(1...6)
                    .focused($focused)
                    .padding(.horizontal, 14).padding(.vertical, 10)
                    .glassChrome(RoundedRectangle(cornerRadius: 22, style: .continuous))
                Button { submit() } label: {
                    Image(systemName: "arrow.up").font(.headline.bold()).frame(width: 42, height: 42)
                }
                .buttonStyle(.plain)
                .glassChrome(Circle(), interactive: true, tint: .joltsAccent)
                .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                .accessibilityLabel("Send")
            }
        }
        .padding(.horizontal, 12).padding(.bottom, 8).padding(.top, 4)
    }

    private func targetChip(_ id: String?, _ name: String) -> some View {
        Button(name) { target = id }
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 10).padding(.vertical, 6)
            .buttonStyle(.plain)
            .glassChrome(Capsule(), interactive: true, tint: target == id ? .joltsAccent : nil)
            .accessibilityAddTraits(target == id ? .isSelected : [])
    }

    private func submit() {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        draft = ""
        let to = chat?.isGroup == true ? target : chat?.joltIds.first
        Task { await store.send(chatId: chatId, content: text, effort: effort, joltId: to) }
    }
}

/// Low / Medium / High / Max with the usage cost of each, shown before sending. Max is S2-only.
struct EffortSlider: View {
    @Binding var effort: Effort
    @EnvironmentObject private var store: AppStore
    @Namespace private var ns
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var maxAllowed: Bool { store.limits?.allowMaxEffort ?? (store.tier == .s2) }

    private func cost(_ e: Effort) -> String {
        if let c = store.config?.effortInfo?[e.rawValue]?.credits { return c == 0 ? "free" : "\(Int(c)) cr" }
        return ""
    }

    var body: some View {
        VStack(spacing: 4) {
            GlassGroup(spacing: 6) {
                HStack(spacing: 4) {
                    ForEach(Effort.allCases) { e in
                        let locked = e == .max && !maxAllowed
                        Button {
                            guard !locked else { store.lastError = "Max effort is S2-only. Unlock S2 with invites or credits."; return }
                            withAnimation(MotionAware.spring(reduceMotion)) { effort = e }
                        } label: {
                            VStack(spacing: 1) {
                                HStack(spacing: 3) {
                                    if locked { Image(systemName: "lock.fill").font(.caption2) }
                                    Text(e.label).font(.caption.weight(.semibold))
                                }
                                Text(cost(e)).font(.system(size: 9)).foregroundStyle(.secondary)
                            }
                            .frame(maxWidth: .infinity).padding(.vertical, 6)
                            .background {
                                if effort == e {
                                    Capsule().fill(Color.joltsAccent.opacity(0.45)).matchedGeometryEffect(id: "sel", in: ns)
                                }
                            }
                            .opacity(locked ? 0.5 : 1)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("\(e.label) effort, \(cost(e))\(locked ? ", S2 only" : "")")
                        .accessibilityAddTraits(effort == e ? .isSelected : [])
                    }
                }
                .padding(4)
                .glassChrome(Capsule(), interactive: true)
            }
            if let d = store.config?.effortInfo?[effort.rawValue]?.description {
                Text(d).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
            }
        }
    }
}

struct MessageBubble: View {
    var message: Message
    var isUser: Bool { message.fromType == "user" }

    var body: some View {
        switch message.kind ?? "text" {
        case "handoff":
            Label("\(message.fromName ?? "Jolt") → \(message.toName ?? "jolt"): \(message.content)", systemImage: "arrow.triangle.branch")
                .font(.footnote).foregroundStyle(.secondary)
                .padding(8).frame(maxWidth: .infinity, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: 10).strokeBorder(.white.opacity(0.12), style: StrokeStyle(lineWidth: 1, dash: [4])))
        case "activity", "system":
            Text(message.content).font(.caption).foregroundStyle(.secondary).frame(maxWidth: .infinity)
        default:
            HStack(alignment: .bottom, spacing: 8) {
                if isUser { Spacer(minLength: 40) } else { AvatarView(spec: message.fromAvatar, size: 28) }
                VStack(alignment: isUser ? .trailing : .leading, spacing: 3) {
                    if !isUser, let n = message.fromName { Text(n).font(.caption.bold()).foregroundStyle(.secondary) }
                    Text(LocalizedStringKey(message.content))
                        .textSelection(.enabled)
                        .padding(.horizontal, 12).padding(.vertical, 8)
                        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(isUser ? Color.joltsAccent.opacity(0.85) : Color.joltsCard))
                    if let f = message.file { Label(f.name, systemImage: "doc").font(.caption).foregroundStyle(.secondary) }
                    meta.font(.caption2).foregroundStyle(.secondary)
                }
                if !isUser { Spacer(minLength: 40) }
            }
        }
    }

    @ViewBuilder private var meta: some View {
        let time = message.createdAt.asDate.formatted(date: .omitted, time: .shortened)
        if message.pending == true {
            Label("Queued — sends when online", systemImage: "clock")
        } else {
            let model = message.meta?["model"]?.stringValue
            let fallbacks = message.meta?["fallbacks"]?.stringValue
            let eff = message.meta?["effort"]?.stringValue
            Text([time, model.map { "answered by \($0)" }, (fallbacks?.isEmpty == false) ? "fell back from \(fallbacks!)" : nil, eff.map { "\($0) effort" }]
                .compactMap { $0 }.joined(separator: " · "))
        }
    }
}

struct TaskStrip: View {
    var task: TaskView
    @EnvironmentObject private var store: AppStore
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Image(systemName: icon).foregroundStyle(color)
                Text(task.title).font(.footnote.weight(.semibold)).lineLimit(1)
                Spacer()
                Text(task.status.replacingOccurrences(of: "_", with: " ")).font(.caption2).foregroundStyle(color)
            }
            if let p = task.progress, let total = p.total, total > 0 {
                ProgressView(value: Double(p.step ?? 0), total: Double(total))
                if let l = p.label, !l.isEmpty { Text(l).font(.caption2).foregroundStyle(.secondary) }
            }
            if let last = task.activity?.last { Text(last.text).font(.caption2).foregroundStyle(.secondary).lineLimit(2) }
        }
        .padding(10).cardSurface(radius: 12)
    }
    private var icon: String {
        switch task.status { case "working": return "gearshape.2"; case "needs_approval": return "hand.raised"; case "blocked": return "exclamationmark.octagon"; default: return "hourglass" }
    }
    private var color: Color {
        switch task.status { case "working": return .blue; case "needs_approval": return .orange; case "blocked": return .red; default: return .secondary }
    }
}

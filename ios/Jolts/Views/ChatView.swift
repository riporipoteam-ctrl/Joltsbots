import SwiftUI

struct ChatView: View {
    var chatId: String
    @EnvironmentObject private var store: AppStore
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var draft = ""
    @State private var target: String? = nil
    @State private var effort: EffortLevel = .medium
    @State private var effortLoaded = false
    @FocusState private var focused: Bool

    private var chat: ChatSummary? { store.chat(chatId) }
    private var msgs: [Message] { store.messages[chatId] ?? [] }
    private var typingJolts: [Jolt] { (store.typing[chatId] ?? []).compactMap { store.jolt($0) } }
    private var typingNames: String { typingJolts.map(\.name).joined(separator: ", ") }
    private var firstJolt: Jolt? { store.jolt(chat?.joltIds.first) }
    private var canSend: Bool {
        !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && typingJolts.isEmpty
    }

    var body: some View {
        ZStack {
            AuroraBackground()
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 12) {
                        if msgs.isEmpty { emptyState }
                        ForEach(msgs) { m in MessageBubble(message: m).id(m.id) }
                        if !typingJolts.isEmpty { typingRow.id("typing") }
                        Color.clear.frame(height: 1).id("bottom")
                    }
                    .padding(.horizontal, 14).padding(.top, 10)
                }
                .scrollDismissesKeyboard(.interactively)
                .onAppear { proxy.scrollTo("bottom", anchor: .bottom) }
                .onChange(of: msgs.count) { _, _ in
                    withAnimation(MotionAware.spring(reduceMotion)) { proxy.scrollTo("bottom", anchor: .bottom) }
                }
                .onChange(of: typingJolts.count) { _, _ in
                    withAnimation(MotionAware.spring(reduceMotion)) { proxy.scrollTo("bottom", anchor: .bottom) }
                }
            }
        }
        .safeAreaInset(edge: .bottom) { composer }
        .navigationTitle(chat?.title ?? "Chat")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(.hidden, for: .navigationBar)
        .toolbar {
            if let j = firstJolt, chat?.isGroup == false {
                ToolbarItem(placement: .topBarTrailing) {
                    NavigationLink(value: Route.jolt(j.id)) {
                        AvatarView(spec: j.avatar ?? AvatarSpec(), size: 30, isMain: j.isMain ?? false)
                    }
                    .accessibilityLabel("\(j.name) details")
                }
            }
        }
        .onAppear {
            if !effortLoaded, let j = firstJolt {
                effort = store.effortDefault(for: j)
                effortLoaded = true
            }
        }
        .task(id: chatId) {
            while !Task.isCancelled {
                await store.loadMessages(chatId)
                try? await Task.sleep(nanoseconds: 4_000_000_000)
            }
        }
    }

    private var emptyState: some View {
        VStack(spacing: 8) {
            Image(systemName: "bubble.left.and.bubble.right.fill").font(.largeTitle).foregroundStyle(.white.opacity(0.22))
            Text("No messages yet.").font(.subheadline).foregroundStyle(.white.opacity(0.5))
        }
        .frame(maxWidth: .infinity).padding(.top, 56)
    }

    private var typingRow: some View {
        HStack(alignment: .bottom, spacing: 8) {
            AvatarView(spec: typingJolts.first?.avatar ?? AvatarSpec(), size: 28)
            VStack(alignment: .leading, spacing: 4) {
                Text(typingNames).font(.system(size: 11, weight: .bold)).foregroundStyle(.white.opacity(0.5)).padding(.leading, 4)
                HStack(spacing: 8) {
                    TypingDots()
                    Text("thinking…").font(.footnote).foregroundStyle(.white.opacity(0.55))
                }
                .padding(.horizontal, 14).padding(.vertical, 12)
                .background(RoundedRectangle(cornerRadius: 20, style: .continuous).fill(Color.white.opacity(0.08)))
                .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(Color.white.opacity(0.10), lineWidth: 1))
            }
            Spacer(minLength: 48)
        }
        .transition(.opacity)
    }

    // MARK: - composer

    private var composer: some View {
        VStack(spacing: 10) {
            if chat?.isGroup == true { groupTargets }
            effortBar
            HStack(alignment: .bottom, spacing: 8) {
                TextField("", text: $draft, prompt: Text(chat?.isGroup == true ? "Message the group…" : "Message \(firstJolt?.name ?? "your jolt")…").foregroundStyle(.white.opacity(0.35)), axis: .vertical)
                    .lineLimit(1...5)
                    .focused($focused)
                    .foregroundStyle(.white)
                    .padding(.horizontal, 14).padding(.vertical, 11)
                    .background(RoundedRectangle(cornerRadius: 22, style: .continuous).fill(Color.white.opacity(0.08)))
                    .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).strokeBorder(focused ? Color.violet.opacity(0.7) : Color.white.opacity(0.10), lineWidth: 1))
                Button { submit() } label: {
                    Image(systemName: "arrow.up").font(.system(size: 17, weight: .heavy)).foregroundStyle(.white)
                        .frame(width: 46, height: 46)
                        .background(Circle().fill(canSend ? AnyShapeStyle(Color.accentGradient) : AnyShapeStyle(Color.white.opacity(0.12))))
                        .shadow(color: Color.violet.opacity(canSend ? 0.45 : 0), radius: 14, x: 0, y: 6)
                }
                .buttonStyle(.plain)
                .disabled(!canSend)
                .accessibilityLabel("Send")
            }
        }
        .padding(.horizontal, 12).padding(.top, 10).padding(.bottom, 6)
        .background(
            ZStack {
                Rectangle().fill(.ultraThinMaterial)
                Rectangle().fill(Color.ink.opacity(0.55))
            }
            .ignoresSafeArea(edges: .bottom)
        )
        .overlay(alignment: .top) { Rectangle().fill(Color.white.opacity(0.08)).frame(height: 0.5) }
    }

    private var groupTargets: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                targetChip(nil, "Everyone")
                ForEach((store.jolts.filter { (chat?.joltIds ?? []).contains($0.id) }), id: \.id) { j in
                    targetChip(j.id, j.name)
                }
            }
        }
    }

    /// Effort slider: Low / Medium / High / Max. Max is S2-only.
    private var effortBar: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                ForEach(EffortLevel.allCases) { level in
                    Button {
                        if level == .max && !store.s2Active {
                            store.lastError = "Max is S2-only. Unlock S2 in Plan with invites or credits."
                        } else {
                            effort = level
                        }
                    } label: {
                        HStack(spacing: 4) {
                            if level == .max {
                                Image(systemName: "lock.fill").font(.system(size: 8, weight: .bold)).opacity(store.s2Active ? 0 : 0.7)
                            }
                            Text(level.label).font(.system(size: 12, weight: .semibold))
                        }
                        .foregroundStyle(effort == level ? Color.white : Color.white.opacity(level == .max && !store.s2Active ? 0.32 : 0.6))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 7)
                        .background(Capsule().fill(effort == level ? AnyShapeStyle(Color.accentGradient) : AnyShapeStyle(Color.white.opacity(0.06))))
                        .overlay(Capsule().strokeBorder(effort == level ? Color.white.opacity(0.25) : Color.white.opacity(0.08), lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Effort \(level.label)")
                    .accessibilityAddTraits(effort == level ? .isSelected : [])
                }
            }
            Text("Effort \(effort.label): \(effort.blurb)")
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(.white.opacity(0.45))
                .lineLimit(2)
                .padding(.horizontal, 4)
        }
    }

    private func targetChip(_ id: String?, _ name: String) -> some View {
        Button(name) { target = id }
            .font(.system(size: 12, weight: .semibold))
            .foregroundStyle(target == id ? Color.white : Color.white.opacity(0.55))
            .padding(.horizontal, 12).padding(.vertical, 7)
            .background(Capsule().fill(target == id ? Color.violet.opacity(0.45) : Color.white.opacity(0.06)))
            .overlay(Capsule().strokeBorder(target == id ? Color.violet.opacity(0.8) : Color.white.opacity(0.08), lineWidth: 1))
            .buttonStyle(.plain)
            .accessibilityAddTraits(target == id ? .isSelected : [])
    }

    private func submit() {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard canSend else { return }
        draft = ""
        let to = chat?.isGroup == true ? target : chat?.joltIds.first
        Task { await store.send(chatId: chatId, text: text, targetJoltId: to, effort: effort) }
    }
}

struct MessageBubble: View {
    var message: Message
    private var isUser: Bool { message.fromType == "user" }
    private var isSystem: Bool { message.fromType == "system" || message.kind == "system" }

    var body: some View {
        if isSystem {
            HStack {
                Spacer(minLength: 24)
                Text(message.content)
                    .font(.footnote)
                    .foregroundStyle(.white.opacity(0.62))
                    .multilineTextAlignment(.center)
                Spacer(minLength: 24)
            }
            .padding(.vertical, 2)
        } else {
            HStack(alignment: .bottom, spacing: 8) {
                if isUser { Spacer(minLength: 48) } else { AvatarView(spec: message.fromAvatar ?? AvatarSpec(), size: 28) }
                VStack(alignment: isUser ? .trailing : .leading, spacing: 4) {
                    if !isUser, let n = message.fromName {
                        Text(n).font(.system(size: 11, weight: .bold)).foregroundStyle(.white.opacity(0.5)).padding(.leading, 4)
                    }
                    Text(message.content)
                        .textSelection(.enabled)
                        .font(.system(size: 15))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 14).padding(.vertical, 10)
                        .background(bubble)
                    meta.padding(.horizontal, 4)
                }
                if !isUser { Spacer(minLength: 48) }
            }
        }
    }

    @ViewBuilder private var bubble: some View {
        if isUser {
            RoundedRectangle(cornerRadius: 20, style: .continuous).fill(Color.accentGradient)
        } else {
            RoundedRectangle(cornerRadius: 20, style: .continuous).fill(Color.white.opacity(0.08))
                .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(Color.white.opacity(0.10), lineWidth: 1))
        }
    }

    private var meta: some View {
        let time = message.createdAt.asDate.formatted(date: .omitted, time: .shortened)
        var bits: [String] = [time]
        if let model = message.meta?["model"]?.stringValue { bits.append(model) }
        if let effort = message.meta?["effort"]?.stringValue { bits.append("\(EffortLevel.from(effort).label) effort") }
        return Text(bits.joined(separator: " · "))
            .font(.system(size: 10, weight: .medium))
            .foregroundStyle(.white.opacity(0.35))
    }
}

extension Double {
    var asDate: Date { Date(timeIntervalSince1970: self / 1000) }
}

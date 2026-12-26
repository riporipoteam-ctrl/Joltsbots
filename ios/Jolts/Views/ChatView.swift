import SwiftUI

struct ChatView: View {
    var chatId: String
    @EnvironmentObject private var store: AppStore
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var draft = ""
    @State private var target: String? = nil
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
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 10) {
                    if msgs.isEmpty {
                        VStack(spacing: 8) {
                            Image(systemName: "bubble.left.and.bubble.right").font(.largeTitle).foregroundStyle(.tertiary)
                            Text("No messages yet.").foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity).padding(.top, 48)
                    }
                    ForEach(msgs) { m in MessageBubble(message: m).id(m.id) }
                    if !typingJolts.isEmpty {
                        HStack(spacing: 8) {
                            AvatarView(spec: typingJolts.first?.avatar ?? AvatarSpec(), size: 28)
                            HStack(spacing: 6) {
                                ProgressView().controlSize(.mini)
                                Text("\(typingNames) \(typingJolts.count == 1 ? "is" : "are") thinking…")
                                    .font(.footnote).foregroundStyle(.secondary)
                            }
                            .padding(.horizontal, 12).padding(.vertical, 9)
                            .cardSurface(radius: 16)
                            Spacer(minLength: 40)
                        }
                        .id("typing")
                    }
                    Color.clear.frame(height: 1).id("bottom")
                }
                .padding(.horizontal, 14).padding(.top, 10)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Color.joltsBG)
            .onAppear { proxy.scrollTo("bottom", anchor: .bottom) }
            .onChange(of: msgs.count) { _, _ in
                withAnimation(MotionAware.spring(reduceMotion)) { proxy.scrollTo("bottom", anchor: .bottom) }
            }
            .onChange(of: typingJolts.count) { _, _ in
                withAnimation(MotionAware.spring(reduceMotion)) { proxy.scrollTo("bottom", anchor: .bottom) }
            }
        }
        .safeAreaInset(edge: .bottom) { composer }
        .navigationTitle(chat?.title ?? "Chat")
        .navigationBarTitleDisplayMode(.inline)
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
        .task(id: chatId) {
            while !Task.isCancelled {
                await store.loadMessages(chatId)
                try? await Task.sleep(nanoseconds: 4_000_000_000)
            }
        }
    }

    private var composer: some View {
        VStack(spacing: 8) {
            if !store.hasGeminiKey {
                Button {
                    store.selectedTab = 1
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "key.fill")
                        Text("Add your free Gemini API key in Settings to get replies.")
                        Image(systemName: "chevron.right").font(.caption2.weight(.bold))
                    }
                    .font(.caption.weight(.medium))
                    .foregroundStyle(Color.joltsAccent)
                    .padding(.horizontal, 12).padding(.vertical, 8)
                    .frame(maxWidth: .infinity)
                    .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Color.joltsAccentSoft))
                }
                .buttonStyle(.plain)
            }
            if chat?.isGroup == true {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        targetChip(nil, "Everyone")
                        ForEach((store.jolts.filter { (chat?.joltIds ?? []).contains($0.id) }), id: \.id) { j in
                            targetChip(j.id, j.name)
                        }
                    }
                }
            }
            HStack(alignment: .bottom, spacing: 8) {
                TextField(chat?.isGroup == true ? "Message the group…" : "Message \(firstJolt?.name ?? "your jolt")…", text: $draft, axis: .vertical)
                    .lineLimit(1...6)
                    .focused($focused)
                    .fieldStyle(focused: focused)
                Button { submit() } label: {
                    Image(systemName: "arrow.up").font(.system(size: 17, weight: .bold)).foregroundStyle(.white)
                        .frame(width: 44, height: 44)
                        .background(Circle().fill(Color.joltsAccent.opacity(canSend ? 1 : 0.35)))
                }
                .buttonStyle(.plain)
                .disabled(!canSend)
                .accessibilityLabel("Send")
            }
        }
        .padding(.horizontal, 12).padding(.bottom, 8).padding(.top, 8)
        .background(Color.joltsBG.opacity(0.95))
    }

    private func targetChip(_ id: String?, _ name: String) -> some View {
        Button(name) { target = id }
            .font(.caption.weight(.semibold))
            .foregroundStyle(target == id ? Color.joltsAccent : .secondary)
            .padding(.horizontal, 12).padding(.vertical, 7)
            .background(Capsule().fill(target == id ? Color.joltsAccentSoft : Color.joltsField))
            .overlay(Capsule().strokeBorder(target == id ? Color.joltsAccent.opacity(0.5) : Color.joltsStroke, lineWidth: 1))
            .buttonStyle(.plain)
            .accessibilityAddTraits(target == id ? .isSelected : [])
    }

    private func submit() {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard canSend else { return }
        draft = ""
        let to = chat?.isGroup == true ? target : chat?.joltIds.first
        Task { await store.send(chatId: chatId, text: text, targetJoltId: to) }
    }
}

struct MessageBubble: View {
    var message: Message
    private var isUser: Bool { message.fromType == "user" }
    private var isSystem: Bool { message.fromType == "system" || message.kind == "system" }

    var body: some View {
        if isSystem {
            Text(message.content)
                .font(.caption)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 4)
                .padding(.horizontal, 16)
                .textSelection(.enabled)
        } else {
            HStack(alignment: .bottom, spacing: 8) {
                if isUser { Spacer(minLength: 44) } else { AvatarView(spec: message.fromAvatar ?? AvatarSpec(), size: 28) }
                VStack(alignment: isUser ? .trailing : .leading, spacing: 3) {
                    if !isUser, let n = message.fromName {
                        Text(n).font(.caption.weight(.bold)).foregroundStyle(.secondary)
                    }
                    Text(LocalizedStringKey(message.content))
                        .textSelection(.enabled)
                        .foregroundStyle(isUser ? Color.white : Color.primary)
                        .padding(.horizontal, 13).padding(.vertical, 9)
                        .background(bubble)
                    meta.font(.caption2).foregroundStyle(.secondary)
                }
                if !isUser { Spacer(minLength: 44) }
            }
        }
    }

    @ViewBuilder private var bubble: some View {
        if isUser {
            RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Color.joltsAccent)
        } else {
            RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Color.joltsCard)
                .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Color.joltsStroke, lineWidth: 1))
        }
    }

    private var meta: some View {
        let time = message.createdAt.asDate.formatted(date: .omitted, time: .shortened)
        let model = message.meta?["model"]?.stringValue
        return Text([time, model.map { "answered by \($0)" }].compactMap { $0 }.joined(separator: " · "))
    }
}

extension Double {
    var asDate: Date { Date(timeIntervalSince1970: self / 1000) }
}

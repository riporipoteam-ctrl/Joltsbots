import SwiftUI

enum Route: Hashable {
    case chat(String)
    case jolt(String)
}

struct RosterView: View {
    @EnvironmentObject private var store: AppStore
    @State private var path: [Route] = []
    @State private var showNewGroup = false
    @State private var showAddJolt = false
    @State private var search = ""
    @State private var joltToDelete: Jolt?
    @State private var chatToDelete: ChatSummary?
    @State private var showSignOutConfirm = false

    private var filteredJolts: [Jolt] {
        let all = store.jolts
        guard !search.isEmpty else { return all }
        return all.filter { $0.name.localizedCaseInsensitiveContains(search) || ($0.role ?? "").localizedCaseInsensitiveContains(search) || ($0.personality ?? "").localizedCaseInsensitiveContains(search) }
    }

    private var filteredGroups: [ChatSummary] {
        let all = store.chats.filter { $0.isGroup }
        guard !search.isEmpty else { return all }
        return all.filter { $0.title.localizedCaseInsensitiveContains(search) || ($0.preview ?? "").localizedCaseInsensitiveContains(search) }
    }

    private var workingCount: Int { store.jolts.filter { store.joltStatus($0.id) == "working" }.count }

    private var planChipText: String {
        if store.s2Active { return "S2 active" }
        if store.credits > 0 { return "\(store.credits) credits" }
        return "S1 free"
    }

    private func preview(for jolt: Jolt) -> String? {
        guard let chat = store.chats.first(where: { !$0.isGroup && $0.joltIds == [jolt.id] }),
              let p = chat.preview, !p.isEmpty else { return nil }
        return p
    }

    var body: some View {
        NavigationStack(path: $path) {
            ZStack {
                AuroraBackground()
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        hero
                        pulseRow
                        searchBar

                        SectionTitle(title: "Your jolts", detail: "\(store.jolts.count) in your team")
                        LazyVStack(spacing: 12) {
                            ForEach(filteredJolts) { j in
                                Button { Task { await openDM(j) } } label: {
                                    JoltCard(jolt: j, preview: preview(for: j), status: store.joltStatus(j.id), tier: store.effectiveTier(for: j))
                                }
                                .buttonStyle(.plain)
                                .contextMenu {
                                    Button { path.append(.jolt(j.id)) } label: { Label("Details", systemImage: "info.circle") }
                                    Button { Task { await store.togglePin(j) } } label: { Label(j.pinned == true ? "Unpin" : "Pin to top", systemImage: "pin") }
                                    if j.isMain != true {
                                        Button(role: .destructive) { joltToDelete = j } label: { Label("Delete", systemImage: "trash") }
                                    }
                                }
                                .transition(.opacity.combined(with: .scale(scale: 0.97)))
                            }
                        }

                        if filteredJolts.isEmpty && !search.isEmpty {
                            emptySearch
                        }

                        if !filteredGroups.isEmpty {
                            SectionTitle(title: "Group chats", detail: "\(filteredGroups.count)")
                            LazyVStack(spacing: 12) {
                                ForEach(filteredGroups) { c in
                                    NavigationLink(value: Route.chat(c.id)) {
                                        GroupCard(chat: c)
                                    }
                                    .buttonStyle(.plain)
                                    .contextMenu {
                                        Button(role: .destructive) { chatToDelete = c } label: { Label("Delete chat", systemImage: "trash") }
                                    }
                                }
                            }
                        }

                        planFooter
                    }
                    .padding(.horizontal, 18)
                    .padding(.top, 4)
                    .padding(.bottom, 120)
                }
                .scrollDismissesKeyboard(.interactively)
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(.hidden, for: .navigationBar)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Menu {
                        if let me = store.me { Text(me.email) }
                        Button("Sign out", role: .destructive) { showSignOutConfirm = true }
                    } label: {
                        Image(systemName: "person.crop.circle").font(.title3)
                    }
                    .accessibilityLabel("Account")
                }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button { showNewGroup = true } label: { Image(systemName: "person.2.fill") }
                        .accessibilityLabel("New group chat")
                    Button { showAddJolt = true } label: { Image(systemName: "plus") }
                        .accessibilityLabel("Add a jolt")
                }
            }
            .navigationDestination(for: Route.self) { r in
                switch r {
                case .chat(let id): ChatView(chatId: id)
                case .jolt(let id): JoltDetailView(joltId: id)
                }
            }
            .sheet(isPresented: $showNewGroup) {
                NewGroupSheet { chat in path.append(.chat(chat.id)) }
            }
            .sheet(isPresented: $showAddJolt) { AddJoltSheet() }
            .confirmationDialog("Delete \(joltToDelete?.name ?? "jolt")?", isPresented: Binding(get: { joltToDelete != nil }, set: { if !$0 { joltToDelete = nil } }), titleVisibility: .visible) {
                Button("Delete", role: .destructive) {
                    if let j = joltToDelete { Task { await store.deleteJolt(j) } }
                    joltToDelete = nil
                }
                Button("Cancel", role: .cancel) { joltToDelete = nil }
            } message: {
                Text("Its chat and messages are deleted too. This can't be undone.")
            }
            .confirmationDialog("Delete this group chat?", isPresented: Binding(get: { chatToDelete != nil }, set: { if !$0 { chatToDelete = nil } }), titleVisibility: .visible) {
                Button("Delete", role: .destructive) {
                    if let c = chatToDelete { Task { await store.deleteChat(c) } }
                    chatToDelete = nil
                }
                Button("Cancel", role: .cancel) { chatToDelete = nil }
            } message: {
                Text("The messages in it are deleted too. The jolts stay.")
            }
            .confirmationDialog("Sign out of jolts?", isPresented: $showSignOutConfirm, titleVisibility: .visible) {
                Button("Sign out", role: .destructive) { store.signOut() }
                Button("Cancel", role: .cancel) {}
            }
            .task { await store.refreshAll() }
        }
    }

    // MARK: - pieces

    private var hero: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Image(systemName: "bolt.fill").font(.system(size: 11, weight: .heavy)).foregroundStyle(Color.violet)
                Text("JOLTS").font(.system(size: 11, weight: .heavy)).tracking(2.4).foregroundStyle(.white.opacity(0.5))
            }
            Text("Your team")
                .font(.system(size: 34, weight: .heavy, design: .rounded))
                .foregroundStyle(.white)
            Text("AI teammates you message like coworkers.")
                .font(.subheadline)
                .foregroundStyle(.white.opacity(0.55))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, 6)
    }

    private var pulseRow: some View {
        HStack(spacing: 8) {
            chip(icon: "square.stack.3d.up.fill", text: "\(store.jolts.count) jolts", tint: .violet)
            chip(icon: "bolt.fill", text: workingCount > 0 ? "\(workingCount) working" : "All quiet", tint: workingCount > 0 ? .amber : .white)
            chip(icon: "sparkles", text: planChipText, tint: store.s2Active ? .aqua : .violet)
        }
    }

    private func chip(icon: String, text: String, tint: Color) -> some View {
        HStack(spacing: 5) {
            Image(systemName: icon).font(.system(size: 10, weight: .bold))
            Text(text).font(.system(size: 12, weight: .semibold))
        }
        .foregroundStyle(tint == .white ? Color.white.opacity(0.7) : tint)
        .padding(.horizontal, 10).padding(.vertical, 7)
        .background(Capsule().fill(Color.white.opacity(0.06)))
        .overlay(Capsule().strokeBorder(Color.white.opacity(0.09), lineWidth: 1))
    }

    private var searchBar: some View {
        HStack(spacing: 10) {
            Image(systemName: "magnifyingglass").font(.system(size: 15, weight: .semibold)).foregroundStyle(.white.opacity(0.45))
            TextField("", text: $search, prompt: Text("Search jolts and chats").foregroundStyle(.white.opacity(0.36)))
                .foregroundStyle(.white)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
            if !search.isEmpty {
                Button { search = "" } label: {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(.white.opacity(0.4))
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Clear search")
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 12)
        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Color.white.opacity(0.07)))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Color.white.opacity(0.10), lineWidth: 1))
    }

    private var emptySearch: some View {
        VStack(spacing: 8) {
            Image(systemName: "magnifyingglass").font(.title2).foregroundStyle(.white.opacity(0.35))
            Text("No jolts match \"\(search)\".").font(.subheadline).foregroundStyle(.white.opacity(0.55))
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 28)
    }

    private var planFooter: some View {
        HStack(spacing: 10) {
            Image(systemName: "sparkles").font(.system(size: 12, weight: .bold)).foregroundStyle(Color.violet)
            Text("S1 · Gemini Hydrogen is free for everyone. S2 · Helium unlocks with invites or credits — open Plan to see the limits.")
                .font(.caption)
                .foregroundStyle(.white.opacity(0.45))
            Spacer(minLength: 0)
        }
        .padding(14)
        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Color.white.opacity(0.04)))
        .padding(.top, 6)
    }

    private func openDM(_ j: Jolt) async {
        if let c = await store.openDM(with: j) { path.append(.chat(c.id)) }
    }
}

/// Roster row: avatar with a live status ring, name, preview and tier.
struct JoltCard: View {
    var jolt: Jolt
    var preview: String? = nil
    var status: String = "idle"
    var tier: String = "s1"

    private var ringColors: [Color] {
        switch status {
        case "working": return [Color.amber, Color.rose]
        case "done": return [Color.aqua, Color.blue]
        case "blocked": return [Color.rose, Color.danger]
        default: return [Color.white.opacity(0.25), Color.white.opacity(0.06)]
        }
    }

    var body: some View {
        HStack(spacing: 14) {
            ZStack {
                Circle()
                    .stroke(LinearGradient(colors: ringColors, startPoint: .topLeading, endPoint: .bottomTrailing), lineWidth: 2)
                    .frame(width: 62, height: 62)
                AvatarView(spec: jolt.avatar ?? AvatarSpec(), size: 52, isMain: jolt.isMain ?? false)
            }
            VStack(alignment: .leading, spacing: 5) {
                HStack(spacing: 6) {
                    Text(jolt.name).font(.system(size: 17, weight: .semibold)).foregroundStyle(.white).lineLimit(1)
                    if jolt.isMain == true {
                        Text("MAIN")
                            .font(.system(size: 9, weight: .heavy))
                            .foregroundStyle(Color(hex: "1B0F3A"))
                            .padding(.horizontal, 6).padding(.vertical, 2)
                            .background(Capsule().fill(Color.violet))
                    }
                    if jolt.pinned == true {
                        Image(systemName: "pin.fill").font(.system(size: 9, weight: .bold)).foregroundStyle(.white.opacity(0.45))
                    }
                }
                Text(preview ?? (jolt.role ?? "")).font(.system(size: 13)).foregroundStyle(.white.opacity(0.55)).lineLimit(1)
                HStack(spacing: 6) {
                    StatusPill(state: status)
                    TierBadge(tier: tier)
                }
            }
            Spacer(minLength: 6)
            Image(systemName: "chevron.right").font(.system(size: 12, weight: .bold)).foregroundStyle(.white.opacity(0.25))
        }
        .padding(14)
        .glassCard(radius: 24)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(jolt.name), \(status), \(tier == "s2" ? "S2" : "S1")")
    }
}

struct GroupCard: View {
    var chat: ChatSummary

    var body: some View {
        HStack(spacing: 14) {
            ZStack {
                ForEach(Array((chat.jolts ?? []).prefix(3).enumerated()), id: \.offset) { i, j in
                    AvatarView(spec: j.avatar, size: 32)
                        .overlay(Circle().stroke(Color.ink, lineWidth: 2))
                        .offset(x: CGFloat(i) * 15)
                }
            }
            .frame(width: 68, alignment: .leading)
            VStack(alignment: .leading, spacing: 4) {
                Text(chat.title).font(.system(size: 16, weight: .semibold)).foregroundStyle(.white).lineLimit(1)
                Text(chat.preview?.isEmpty == false ? chat.preview! : "No messages yet")
                    .font(.system(size: 13)).foregroundStyle(.white.opacity(0.55)).lineLimit(1)
            }
            Spacer(minLength: 6)
            Image(systemName: "chevron.right").font(.system(size: 12, weight: .bold)).foregroundStyle(.white.opacity(0.25))
        }
        .padding(14)
        .glassCard(radius: 24)
        .contentShape(Rectangle())
    }
}

struct NewGroupSheet: View {
    var onCreate: (ChatSummary) -> Void
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var selected: Set<String> = []
    @State private var busy = false

    var body: some View {
        NavigationStack {
            ZStack {
                AuroraBackground()
                ScrollView {
                    VStack(spacing: 10) {
                        Text("Pick two or more jolts. Everyone in the group sees the same messages.")
                            .font(.footnote).foregroundStyle(.white.opacity(0.5))
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.bottom, 4)
                        ForEach(store.jolts) { j in
                            Button {
                                if selected.contains(j.id) { selected.remove(j.id) } else { selected.insert(j.id) }
                            } label: {
                                HStack(spacing: 12) {
                                    JoltCard(jolt: j)
                                    Image(systemName: selected.contains(j.id) ? "checkmark.circle.fill" : "circle")
                                        .font(.title3)
                                        .foregroundStyle(selected.contains(j.id) ? Color.violet : Color.white.opacity(0.3))
                                }
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(18)
                }
            }
            .navigationTitle("New group chat")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Create") {
                        busy = true
                        Task {
                            let ordered = store.jolts.map(\.id).filter { selected.contains($0) }
                            if let c = await store.createGroup(with: ordered) { dismiss(); onCreate(c) }
                            busy = false
                        }
                    }.disabled(selected.count < 2 || busy)
                }
            }
        }
        .preferredColorScheme(.dark)
    }
}

struct AddJoltSheet: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var adding: String?

    var body: some View {
        NavigationStack {
            ZStack {
                AuroraBackground()
                ScrollView {
                    VStack(spacing: 12) {
                        ForEach(JoltTemplate.gallery) { t in
                            Button {
                                adding = t.id
                                Task { await store.addJolt(t); dismiss() }
                            } label: {
                                HStack(spacing: 14) {
                                    AvatarView(spec: t.avatar, size: 50)
                                    VStack(alignment: .leading, spacing: 3) {
                                        Text(t.name).font(.system(size: 16, weight: .semibold)).foregroundStyle(.white)
                                        Text(t.description).font(.system(size: 13)).foregroundStyle(.white.opacity(0.55)).lineLimit(2)
                                    }
                                    Spacer(minLength: 8)
                                    if adding == t.id { ProgressView().tint(.white) }
                                    else { Image(systemName: "plus.circle.fill").font(.title3).foregroundStyle(Color.violet) }
                                }
                                .padding(14)
                                .glassCard(radius: 22)
                            }
                            .buttonStyle(.plain)
                            .disabled(adding != nil)
                        }
                    }
                    .padding(18)
                }
            }
            .navigationTitle("Add a jolt")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
        }
        .preferredColorScheme(.dark)
    }
}

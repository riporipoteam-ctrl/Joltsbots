import SwiftUI

enum Route: Hashable {
    case chat(String)
    case jolt(String, computer: Bool)
}

struct RosterView: View {
    @EnvironmentObject private var store: AppStore
    @State private var path: [Route] = []
    @State private var showNewGroup = false
    @State private var showAddJolt = false
    @State private var search = ""

    private func bucket(_ s: String?) -> String {
        switch s {
        case "waiting", "blocked": return "Needs you"
        case "working": return "Working"
        case "done": return "Finished"
        default: return "Idle"
        }
    }
    private var filtered: [Jolt] {
        let all = store.jolts.sorted { ($0.isMain ?? false) && !($1.isMain ?? false) || (($0.pinned ?? false) && !($1.pinned ?? false)) }
        guard !search.isEmpty else { return all }
        return all.filter { $0.name.localizedCaseInsensitiveContains(search) || ($0.role ?? "").localizedCaseInsensitiveContains(search) }
    }

    var body: some View {
        NavigationStack(path: $path) {
            List {
                if !store.pendingApprovals.isEmpty {
                    Section("Needs your approval") {
                        ForEach(store.pendingApprovals) { a in ApprovalCard(approval: a) }
                    }
                }
                ForEach(["Needs you", "Working", "Finished", "Idle"], id: \.self) { b in
                    let js = filtered.filter { bucket($0.status) == b }
                    if !js.isEmpty {
                        Section(b) {
                            ForEach(js) { j in
                                Button { Task { await openDM(j) } } label: { JoltRow(jolt: j) }
                                    .buttonStyle(.plain)
                                    .swipeActions {
                                        Button("Details") { path.append(.jolt(j.id, computer: false)) }.tint(.indigo)
                                        Button("Computer") { path.append(.jolt(j.id, computer: true)) }.tint(.blue)
                                    }
                            }
                        }
                    }
                }
                let groups = store.chats.filter { $0.isGroup }
                if !groups.isEmpty {
                    Section("Group chats") {
                        ForEach(groups) { c in
                            NavigationLink(value: Route.chat(c.id)) {
                                HStack(spacing: 10) {
                                    ZStack {
                                        ForEach(Array((c.jolts ?? []).prefix(3).enumerated()), id: \.offset) { i, j in
                                            AvatarView(spec: j.avatar, size: 30).offset(x: CGFloat(i) * 12)
                                        }
                                    }.frame(width: 60, alignment: .leading)
                                    VStack(alignment: .leading) {
                                        Text(c.title).font(.headline)
                                        Text(c.preview ?? "").font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                                    }
                                }
                            }
                        }
                    }
                }
            }
            .listStyle(.insetGrouped)
            .scrollContentBackground(.hidden)
            .background(Color.joltsBG)
            .searchable(text: $search, prompt: "Search jolts")
            .refreshable { await store.refreshAll() }
            .navigationTitle("Your team")
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button { showNewGroup = true } label: { Image(systemName: "person.2.badge.plus") }
                        .accessibilityLabel("New group chat")
                    Button { showAddJolt = true } label: { Image(systemName: "plus") }
                        .accessibilityLabel("Add jolt")
                }
            }
            .navigationDestination(for: Route.self) { r in
                switch r {
                case .chat(let id): ChatView(chatId: id)
                case .jolt(let id, let computer): JoltDetailView(joltId: id, startOnComputer: computer)
                }
            }
            .sheet(isPresented: $showNewGroup) { NewGroupSheet { chat in path.append(.chat(chat.id)) } }
            .sheet(isPresented: $showAddJolt) { AddJoltSheet() }
            .onChange(of: store.autoOpenChatId) { _, id in if let id { path = [.chat(id)] } }
            .onChange(of: store.autoOpenJoltId) { _, id in if let id { path = [.jolt(id, computer: store.autoOpenComputer)] } }
            .onAppear {
                if let id = store.autoOpenChatId { path = [.chat(id)] }
                else if let id = store.autoOpenJoltId { path = [.jolt(id, computer: store.autoOpenComputer)] }
            }
        }
    }

    private func openDM(_ j: Jolt) async {
        if let c = await store.openChat(with: [j.id], group: false) { path.append(.chat(c.id)) }
    }
}

struct JoltRow: View {
    var jolt: Jolt
    var body: some View {
        HStack(spacing: 12) {
            AvatarView(spec: jolt.avatar, size: 46, status: jolt.status, isMain: jolt.isMain ?? false)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(jolt.name).font(.headline)
                    if jolt.isMain == true { Text("MAIN").font(.caption2.bold()).padding(.horizontal, 5).padding(.vertical, 1).background(Capsule().fill(.yellow.opacity(0.25))) }
                    Text((jolt.tier ?? .s1).rawValue.uppercased()).font(.caption2.bold()).foregroundStyle(.secondary)
                }
                Text(statusLine).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer()
            if jolt.computer?.state == "awake" {
                Image(systemName: "globe").foregroundStyle(.blue).accessibilityLabel("Browser awake")
            }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
    private var statusLine: String {
        let s = (jolt.status ?? "idle").capitalized
        if let n = jolt.statusNote, !n.isEmpty { return "\(s) · \(n)" }
        return "\(s) · \(jolt.role ?? "")"
    }
}

struct NewGroupSheet: View {
    var onCreate: (ChatSummary) -> Void
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var selected: Set<String> = []
    var body: some View {
        NavigationStack {
            List(store.jolts) { j in
                Button {
                    if selected.contains(j.id) { selected.remove(j.id) } else { selected.insert(j.id) }
                } label: {
                    HStack { JoltRow(jolt: j); Image(systemName: selected.contains(j.id) ? "checkmark.circle.fill" : "circle") }
                }.buttonStyle(.plain)
            }
            .navigationTitle("New group chat").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Create") {
                        Task {
                            if let c = await store.openChat(with: Array(selected), group: true) { dismiss(); onCreate(c) }
                        }
                    }.disabled(selected.count < 2)
                }
            }
        }
    }
}

struct AddJoltSheet: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            List(store.config?.templates ?? []) { t in
                Button {
                    Task {
                        do { _ = try await store.api.createJolt(templateSlug: t.slug); await store.refreshAll(); dismiss() }
                        catch { store.lastError = error.localizedDescription }
                    }
                } label: {
                    HStack(spacing: 12) {
                        AvatarView(spec: t.avatar, size: 40)
                        VStack(alignment: .leading) { Text(t.name).font(.headline); Text(t.description).font(.footnote).foregroundStyle(.secondary).lineLimit(2) }
                    }
                }.buttonStyle(.plain)
            }
            .navigationTitle("Add a jolt").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
            .safeAreaInset(edge: .bottom) {
                if let l = store.limits {
                    Text("\(store.jolts.count) of \(l.jolts ?? 0) jolts on \(l.label ?? store.tier.rawValue.uppercased())")
                        .font(.footnote).padding(10).glassChrome()
                }
            }
        }
    }
}

struct ApprovalCard: View {
    var approval: ApprovalView
    @EnvironmentObject private var store: AppStore
    @State private var busy = false
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                AvatarView(spec: approval.joltAvatar, size: 26)
                Text(approval.kind.uppercased()).font(.caption.bold()).foregroundStyle(.orange)
                Spacer()
                Group {
                    if approval.status == "pending" {
                        Text("expires in ") + Text(approval.expiresAt.asDate, style: .relative)
                    } else {
                        Text(approval.status.replacingOccurrences(of: "_", with: " "))
                    }
                }
                .font(.caption2).foregroundStyle(.secondary)
            }
            Text(approval.title).font(.headline)
            if !approval.detail.isEmpty { Text(approval.detail).font(.footnote).foregroundStyle(.secondary).lineLimit(6) }
            if let s = approval.scopeNote, !s.isEmpty { Label(s, systemImage: "lock.shield").font(.caption).foregroundStyle(.secondary) }
            if approval.status == "pending" {
                GlassGroup {
                    HStack(spacing: 8) {
                        Button("Allow once") { decide("once") }.glassButton(tint: .green)
                        Button("Always allow") { decide("always") }.glassButton(tint: .blue)
                        Button("Deny") { decide("deny") }.glassButton(tint: .red)
                    }
                }
                .disabled(busy)
            } else if let r = approval.result, !r.isEmpty {
                Text(r).font(.caption).foregroundStyle(.secondary).lineLimit(3)
            }
        }
        .padding(.vertical, 6)
    }
    private func decide(_ d: String) {
        busy = true
        Task { await store.decide(approval, d); busy = false }
    }
}

extension View {
    /// Small custom tappable control on glass (interactive on iOS 26).
    func glassButton(tint: Color) -> some View {
        self.font(.footnote.weight(.semibold))
            .padding(.horizontal, 12).padding(.vertical, 8)
            .buttonStyle(.plain)
            .glassChrome(Capsule(), interactive: true, tint: tint)
    }
}

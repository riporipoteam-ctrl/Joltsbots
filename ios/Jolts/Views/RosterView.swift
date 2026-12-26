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

    private var filteredJolts: [Jolt] {
        let all = store.jolts
        guard !search.isEmpty else { return all }
        return all.filter { $0.name.localizedCaseInsensitiveContains(search) || ($0.role ?? "").localizedCaseInsensitiveContains(search) }
    }

    private var filteredGroups: [ChatSummary] {
        let all = store.chats.filter { $0.isGroup }
        guard !search.isEmpty else { return all }
        return all.filter { $0.title.localizedCaseInsensitiveContains(search) || ($0.preview ?? "").localizedCaseInsensitiveContains(search) }
    }

    private func preview(for jolt: Jolt) -> String? {
        guard let chat = store.chats.first(where: { !$0.isGroup && $0.joltIds == [jolt.id] }),
              let p = chat.preview, !p.isEmpty else { return nil }
        return p
    }

    var body: some View {
        NavigationStack(path: $path) {
            List {
                if !store.hasGeminiKey {
                    Section {
                        Button {
                            store.selectedTab = 1
                        } label: {
                            HStack(spacing: 12) {
                                Image(systemName: "key.fill").foregroundStyle(Color.joltsAccent)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Add your Gemini API key").font(.subheadline.weight(.semibold)).foregroundStyle(.primary)
                                    Text("Free key from Google AI Studio. Needed for replies.").font(.caption).foregroundStyle(.secondary)
                                }
                                Spacer()
                                Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.tertiary)
                            }
                            .padding(.vertical, 2)
                        }
                        .buttonStyle(.plain)
                    }
                }

                Section("Your jolts") {
                    ForEach(filteredJolts) { j in
                        Button { Task { await openDM(j) } } label: {
                            JoltRow(jolt: j, preview: preview(for: j))
                        }
                        .buttonStyle(.plain)
                        .swipeActions(edge: .trailing) {
                            if j.isMain != true {
                                Button(role: .destructive) { joltToDelete = j } label: { Label("Delete", systemImage: "trash") }
                            }
                            Button { path.append(.jolt(j.id)) } label: { Label("Details", systemImage: "info.circle") }.tint(.indigo)
                        }
                        .contextMenu {
                            Button { path.append(.jolt(j.id)) } label: { Label("Details", systemImage: "info.circle") }
                            if j.isMain != true {
                                Button(role: .destructive) { joltToDelete = j } label: { Label("Delete", systemImage: "trash") }
                            }
                        }
                    }
                    if filteredJolts.isEmpty && !search.isEmpty {
                        Text("No jolts match \"\(search)\".").foregroundStyle(.secondary)
                    }
                }

                if !filteredGroups.isEmpty {
                    Section("Group chats") {
                        ForEach(filteredGroups) { c in
                            NavigationLink(value: Route.chat(c.id)) {
                                HStack(spacing: 12) {
                                    ZStack {
                                        ForEach(Array((c.jolts ?? []).prefix(3).enumerated()), id: \.offset) { i, j in
                                            AvatarView(spec: j.avatar, size: 32).offset(x: CGFloat(i) * 13)
                                        }
                                    }
                                    .frame(width: 58, alignment: .leading)
                                    VStack(alignment: .leading, spacing: 2) {
                                        Text(c.title).font(.headline)
                                        Text(c.preview?.isEmpty == false ? c.preview! : "No messages yet").font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                                    }
                                }
                            }
                            .swipeActions(edge: .trailing) {
                                Button(role: .destructive) { chatToDelete = c } label: { Label("Delete", systemImage: "trash") }
                            }
                        }
                    }
                }
            }
            .listStyle(.insetGrouped)
            .scrollContentBackground(.hidden)
            .background(Color.joltsBG)
            .searchable(text: $search, prompt: "Search jolts and chats")
            .refreshable { await store.refreshAll() }
            .navigationTitle("Team")
            .toolbar {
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
            .task { await store.refreshAll() }
        }
    }

    private func openDM(_ j: Jolt) async {
        if let c = await store.openDM(with: j) { path.append(.chat(c.id)) }
    }
}

struct JoltRow: View {
    var jolt: Jolt
    var preview: String? = nil

    var body: some View {
        HStack(spacing: 12) {
            AvatarView(spec: jolt.avatar ?? AvatarSpec(), size: 48, isMain: jolt.isMain ?? false)
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(jolt.name).font(.headline).foregroundStyle(.primary).lineLimit(1)
                    if jolt.isMain == true {
                        Text("MAIN")
                            .font(.system(size: 9, weight: .bold))
                            .foregroundStyle(Color.joltsAccent)
                            .padding(.horizontal, 6).padding(.vertical, 2)
                            .background(Capsule().fill(Color.joltsAccentSoft))
                    }
                }
                if let p = preview {
                    Text(p).font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                } else {
                    Text(jolt.role ?? "").font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                }
            }
            Spacer(minLength: 8)
            Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.tertiary)
        }
        .padding(.vertical, 4)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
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
            List(store.jolts) { j in
                Button {
                    if selected.contains(j.id) { selected.remove(j.id) } else { selected.insert(j.id) }
                } label: {
                    HStack {
                        JoltRow(jolt: j)
                        Image(systemName: selected.contains(j.id) ? "checkmark.circle.fill" : "circle")
                            .foregroundStyle(selected.contains(j.id) ? Color.joltsAccent : Color.secondary)
                    }
                }
                .buttonStyle(.plain)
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
    }
}

struct AddJoltSheet: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var adding: String?

    var body: some View {
        NavigationStack {
            List(JoltTemplate.gallery) { t in
                Button {
                    adding = t.id
                    Task { await store.addJolt(t); dismiss() }
                } label: {
                    HStack(spacing: 12) {
                        AvatarView(spec: t.avatar, size: 44)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(t.name).font(.headline).foregroundStyle(.primary)
                            Text(t.description).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                        }
                        Spacer()
                        if adding == t.id { ProgressView() } else { Image(systemName: "plus.circle.fill").foregroundStyle(Color.joltsAccent) }
                    }
                    .padding(.vertical, 4)
                }
                .buttonStyle(.plain)
                .disabled(adding != nil)
            }
            .navigationTitle("Add a jolt")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } } }
        }
    }
}

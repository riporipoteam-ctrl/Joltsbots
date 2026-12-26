import SwiftUI
import QuickLook

struct JoltDetailView: View {
    var joltId: String
    var startOnComputer: Bool = false
    @EnvironmentObject private var store: AppStore
    @State private var tab = 0
    @State private var showAvatar = false

    private var jolt: Jolt? { store.jolt(joltId) }

    var body: some View {
        VStack(spacing: 0) {
            if let j = jolt {
                HStack(spacing: 14) {
                    Button { showAvatar = true } label: {
                        AvatarView(spec: j.avatar, size: 64, status: j.status, isMain: j.isMain ?? false)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Change avatar")
                    VStack(alignment: .leading, spacing: 2) {
                        Text(j.name).font(.title3.bold())
                        Text(j.role ?? "").font(.subheadline).foregroundStyle(.secondary)
                        Text("\((j.status ?? "idle").capitalized) · \((j.tier ?? .s1).rawValue.uppercased())").font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                }
                .padding()
                .sheet(isPresented: $showAvatar) { AvatarPicker(jolt: j) }
            }
            Picker("Section", selection: $tab) {
                Text("Details").tag(0); Text("Library").tag(1); Text("Computer").tag(2)
            }
            .pickerStyle(.segmented)
            .padding(.horizontal)
            switch tab {
            case 0: JoltDetailsTab(joltId: joltId)
            case 1: LibraryTab(joltId: joltId)
            default: ComputerView(joltId: joltId)
            }
        }
        .background(Color.joltsBG)
        .navigationTitle(jolt?.name ?? "Jolt")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { if startOnComputer { tab = 2 } }
    }
}

struct JoltDetailsTab: View {
    var joltId: String
    @EnvironmentObject private var store: AppStore
    @State private var tasks: [TaskView] = []
    @State private var routines: [RoutineView] = []
    @State private var effort: Effort = .medium

    var body: some View {
        List {
            if let j = store.jolt(joltId) {
                Section("Default effort") {
                    EffortSlider(effort: $effort)
                        .onChange(of: effort) { _, e in
                            guard e != j.effortDefault else { return }
                            Task {
                                do { _ = try await store.api.updateJoltEffort(joltId, e); await store.refreshAll() }
                                catch { store.lastError = error.localizedDescription }
                            }
                        }
                }
                .onAppear { effort = j.effortDefault ?? .medium }
                if let i = j.instructions, !i.isEmpty { Section("Instructions") { Text(i).font(.footnote) } }
                Section("Skills & connectors") {
                    if (j.skills ?? []).isEmpty && (j.connectors ?? []).isEmpty { Text("None installed yet").foregroundStyle(.secondary) }
                    ForEach(j.skills ?? [], id: \.self) { Label($0, systemImage: "wand.and.stars") }
                    ForEach(j.connectors ?? [], id: \.self) { Label($0, systemImage: "link") }
                }
            }
            Section("Tasks") {
                if tasks.isEmpty { Text("No tasks yet").foregroundStyle(.secondary) }
                ForEach(tasks) { t in
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text(t.title).font(.subheadline.weight(.semibold)).lineLimit(2)
                            Spacer()
                            Text(t.status.replacingOccurrences(of: "_", with: " ")).font(.caption).foregroundStyle(.secondary)
                        }
                        if let r = t.result, !r.isEmpty { Text(r).font(.caption).foregroundStyle(.secondary).lineLimit(3) }
                        if let e = t.error, !e.isEmpty { Text(e).font(.caption).foregroundStyle(.red).lineLimit(3) }
                        if let m = t.modelUsed { Text("Model: \(m)").font(.caption2).foregroundStyle(.secondary) }
                    }
                    .swipeActions {
                        if ["queued", "working", "needs_approval", "blocked"].contains(t.status) {
                            Button("Cancel", role: .destructive) { Task { _ = try? await store.api.cancelTask(t.id); await load() } }
                        }
                    }
                }
            }
            Section("Routines") {
                if routines.isEmpty { Text("No routines for this jolt").foregroundStyle(.secondary) }
                ForEach(routines) { r in
                    HStack { Text(r.name); Spacer(); Text(r.enabled ? r.schedule : "paused").font(.caption).foregroundStyle(.secondary) }
                }
            }
        }
        .scrollContentBackground(.hidden)
        .refreshable { await load() }
        .task { await load() }
    }

    private func load() async {
        tasks = (try? await store.api.tasks(joltId: joltId).tasks) ?? []
        routines = ((try? await store.api.routines().routines) ?? []).filter { $0.joltId == joltId }
    }
}

struct LibraryTab: View {
    var joltId: String
    @EnvironmentObject private var store: AppStore
    @State private var files: [FileView] = []
    @State private var loaded = false
    @State private var previewURL: URL?

    var body: some View {
        List {
            if loaded && files.isEmpty { Text("Files, pages and artifacts this jolt makes show up here.").foregroundStyle(.secondary) }
            ForEach(files) { f in
                Button { Task { await open(f) } } label: {
                    HStack {
                        Image(systemName: icon(f.mime)).frame(width: 28)
                        VStack(alignment: .leading) {
                            Text(f.name).lineLimit(1)
                            Text("\(ByteCountFormatter.string(fromByteCount: Int64(f.size), countStyle: .file)) · \(f.createdAt.asDate.formatted(date: .abbreviated, time: .shortened))")
                                .font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        if f.published == true { Image(systemName: "globe").foregroundStyle(.green) }
                    }
                }
                .buttonStyle(.plain)
            }
        }
        .scrollContentBackground(.hidden)
        .quickLookPreview($previewURL)
        .task { files = (try? await store.api.files(joltId: joltId).files) ?? []; loaded = true }
        .refreshable { files = (try? await store.api.files(joltId: joltId).files) ?? [] }
    }

    private func icon(_ mime: String) -> String {
        if mime.hasPrefix("image") { return "photo" }
        if mime.hasPrefix("video") { return "film" }
        if mime.hasPrefix("audio") { return "waveform" }
        if mime.contains("pdf") { return "doc.richtext" }
        if mime.contains("html") { return "safari" }
        return "doc.text"
    }

    /// Downloads to a temp file and opens QuickLook, so documents/media preview in-app.
    private func open(_ f: FileView) async {
        do {
            let data = try await store.api.rawData(f.url)
            let url = FileManager.default.temporaryDirectory.appendingPathComponent(f.id + "-" + f.name)
            try data.write(to: url)
            previewURL = url
        } catch { store.lastError = error.localizedDescription }
    }
}

/// Live view of the jolt's own server-side browser, with take-over.
struct ComputerView: View {
    var joltId: String
    @EnvironmentObject private var store: AppStore
    @StateObject private var socket: BrowserSocket
    @State private var urlField = ""
    @State private var typeField = ""

    init(joltId: String) {
        self.joltId = joltId
        _socket = StateObject(wrappedValue: BrowserSocket(joltId: joltId))
    }

    var body: some View {
        VStack(spacing: 10) {
            if store.config?.browserReady == false {
                Label("This server has no browser runtime configured, so the live computer view is unavailable here.", systemImage: "exclamationmark.triangle")
                    .font(.footnote).foregroundStyle(.orange).padding(.horizontal)
            }
            HStack {
                Circle().fill(socket.awake ? Color.green : Color.gray).frame(width: 8)
                Text(socket.awake ? (socket.takeOver ? "You're in control" : "Awake — jolt is driving") : "Asleep")
                    .font(.caption.weight(.semibold))
                Spacer()
                Text(socket.url).font(.caption2).foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle)
            }
            .padding(.horizontal)

            GeometryReader { geo in
                ZStack {
                    RoundedRectangle(cornerRadius: 14).fill(Color.black)
                    if let img = socket.frame {
                        Image(uiImage: img).resizable().aspectRatio(1280 / 800, contentMode: .fit)
                            .gesture(SpatialTapGesture().onEnded { v in
                                let w: CGFloat = geo.size.width
                                let h: CGFloat = w * CGFloat(800) / CGFloat(1280)
                                let yOff: CGFloat = max(CGFloat(0), (geo.size.height - h) / CGFloat(2))
                                let px: CGFloat = (v.location.x / w) * CGFloat(1280)
                                let py: CGFloat = ((v.location.y - yOff) / h) * CGFloat(800)
                                socket.click(x: Double(px), y: Double(py))
                            })
                            .accessibilityLabel("Live browser view. Tap to click in take-over mode.")
                    } else {
                        VStack(spacing: 8) {
                            Image(systemName: "desktopcomputer").font(.largeTitle).foregroundStyle(.secondary)
                            Text(socket.awake ? "Waiting for first frame…" : "This jolt's computer is asleep.").foregroundStyle(.secondary)
                        }
                    }
                }
            }
            .aspectRatio(1280 / 800, contentMode: .fit)
            .padding(.horizontal)

            GlassGroup {
                HStack(spacing: 8) {
                    Button(socket.awake ? "Sleep" : "Wake") { if socket.awake { socket.sleep() } else { socket.wake() } }.glassButton(tint: .blue)
                    Button("Scroll ↓") { socket.scroll(500) }.glassButton(tint: .gray)
                    Button("Scroll ↑") { socket.scroll(-500) }.glassButton(tint: .gray)
                    if socket.takeOver { Button("Hand back") { socket.handBack() }.glassButton(tint: .green) }
                }
            }

            VStack(spacing: 8) {
                HStack {
                    TextField("Go to URL", text: $urlField).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Button("Go") { socket.navigate(urlField) }.disabled(urlField.isEmpty)
                }
                HStack {
                    TextField("Type into the page (sign-in, 2FA codes)", text: $typeField).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Button("Type") { socket.type(typeField); typeField = "" }.disabled(typeField.isEmpty)
                    Button("Enter") { socket.key("Enter") }
                }
            }
            .padding(12).cardSurface().padding(.horizontal)

            Text("Tapping, typing or navigating takes over this jolt's browser. Logins stay in this jolt's own profile. Hand back when done.")
                .font(.caption2).foregroundStyle(.secondary).padding(.horizontal)
            if let e = socket.error { Text(e).font(.caption2).foregroundStyle(.red).padding(.horizontal) }
            Spacer(minLength: 0)
        }
        .padding(.top, 10)
        .onAppear {
            if let t = store.api.token { socket.connect(baseURL: store.api.baseURL, token: t) }
        }
        .onDisappear { socket.disconnect() }
    }
}

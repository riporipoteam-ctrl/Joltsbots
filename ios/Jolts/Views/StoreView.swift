import SwiftUI

struct OAuthStart: Codable { var url: String }

extension APIClient {
    func connectorToken(_ installId: String, token: String) async throws -> InstallConnectorResponse {
        try await request("/api/connectors/\(installId)/token", method: "POST", body: ["token": token])
    }
    func googleStart(connectorId: String, joltId: String) async throws -> OAuthStart {
        try await request("/api/connectors/oauth/google/start?connectorId=\(connectorId)&joltId=\(joltId)")
    }
}

struct StoreView: View {
    @EnvironmentObject private var store: AppStore
    @State private var section = 0
    @State private var skills: [SkillRec] = []
    @State private var categories: [String] = []
    @State private var catalogue: [ConnectorDef] = []
    @State private var installs: [ConnectorInstall] = []
    @State private var search = ""
    @State private var category: String? = nil
    @State private var pendingSkill: SkillRec?
    @State private var pendingConnector: ConnectorDef?

    var body: some View {
        NavigationStack {
            List {
                Picker("", selection: $section) { Text("Skills").tag(0); Text("Connectors").tag(1) }
                    .pickerStyle(.segmented).listRowBackground(Color.clear)
                if section == 0 {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack {
                            chip(nil, "All")
                            ForEach(categories, id: \.self) { chip($0, $0) }
                        }
                    }.listRowBackground(Color.clear)
                    ForEach(skills.filter { (category == nil || $0.category == category) && (search.isEmpty || $0.name.localizedCaseInsensitiveContains(search) || $0.summary.localizedCaseInsensitiveContains(search)) }) { s in
                        Button { pendingSkill = s } label: {
                            VStack(alignment: .leading, spacing: 4) {
                                HStack { Text(s.name).font(.headline); Spacer(); Text(s.category).font(.caption).foregroundStyle(.secondary) }
                                Text(s.summary).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                                if let n = s.installedFor?.count, n > 0 { Text("Installed on \(n) jolt(s)").font(.caption2).foregroundStyle(.green) }
                            }
                        }.buttonStyle(.plain)
                    }
                } else {
                    if !installs.isEmpty {
                        Section("Installed") {
                            ForEach(installs) { i in
                                VStack(alignment: .leading, spacing: 4) {
                                    HStack { Text(i.name).font(.headline); Spacer(); Text(i.status.replacingOccurrences(of: "_", with: " ")).font(.caption).foregroundStyle(i.status == "connected" ? Color.green : .orange) }
                                    Text("\(i.joltName ?? "jolt") · \(i.accountLabel ?? "")").font(.caption).foregroundStyle(.secondary)
                                    if i.status == "needs_auth" { ConnectAuthRow(install: i) { await load() } }
                                }
                                .swipeActions { Button("Revoke", role: .destructive) { Task { _ = try? await store.api.revokeConnector(i.id); await load() } } }
                            }
                        }
                    }
                    Section("Catalogue") {
                        ForEach(catalogue.filter { search.isEmpty || $0.name.localizedCaseInsensitiveContains(search) }) { c in
                            Button { pendingConnector = c } label: {
                                VStack(alignment: .leading, spacing: 3) {
                                    HStack { Text(c.name).font(.headline); Spacer(); Text(c.auth.uppercased()).font(.caption2.bold()).foregroundStyle(.secondary) }
                                    Text(c.summary).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                                }
                            }.buttonStyle(.plain)
                        }
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Color.joltsBG)
            .searchable(text: $search)
            .navigationTitle("Store")
            .task { await load() }
            .refreshable { await load() }
            .sheet(item: $pendingSkill) { s in InstallSheet(title: s.name, summary: s.summary, permissions: s.permissions ?? [], safety: s.safety, allowEverybody: true) { joltId, target in
                do { let r = try await store.api.installSkill(s.id, joltId: joltId, target: target); store.lastError = nil; await load(); return r.result ?? "Installed." }
                catch { return error.localizedDescription }
            } }
            .sheet(item: $pendingConnector) { c in InstallSheet(title: c.name, summary: c.summary, permissions: c.scopes ?? [], safety: c.authHint, allowEverybody: false) { joltId, _ in
                do { let r = try await store.api.installConnector(c.id, joltId: joltId); await load(); return r.note ?? "Added. Finish connecting it under Installed." }
                catch { return error.localizedDescription }
            } }
        }
    }

    private func chip(_ c: String?, _ title: String) -> some View {
        Button(title) { category = c }
            .font(.caption.weight(.semibold)).padding(.horizontal, 10).padding(.vertical, 6)
            .buttonStyle(.plain)
            .glassChrome(Capsule(), interactive: true, tint: category == c ? .joltsAccent : nil)
    }

    private func load() async {
        if let r = try? await store.api.skills() { skills = r.skills; categories = r.categories }
        if let r = try? await store.api.connectors() { catalogue = r.catalogue; installs = r.installs }
    }
}

struct ConnectAuthRow: View {
    var install: ConnectorInstall
    var reload: () async -> Void
    @EnvironmentObject private var store: AppStore
    @Environment(\.openURL) private var openURL
    @State private var token = ""
    var body: some View {
        switch install.auth {
        case "oauth":
            Button("Connect with Google") {
                Task {
                    do { let r = try await store.api.googleStart(connectorId: install.connectorId, joltId: install.joltId); if let u = URL(string: r.url) { openURL(u) } }
                    catch { store.lastError = error.localizedDescription }
                }
            }.font(.footnote)
        case "token":
            HStack {
                SecureField(install.authHint ?? "Access token", text: $token).font(.footnote)
                Button("Save") { Task { _ = try? await store.api.connectorToken(install.id, token: token); token = ""; await reload() } }.disabled(token.isEmpty)
            }
        default:
            Text(install.authHint ?? "Sign in through this jolt's own browser (Computer tab).").font(.caption).foregroundStyle(.secondary)
        }
    }
}

/// Permission summary shown before anything is installed.
struct InstallSheet: View {
    var title: String
    var summary: String
    var permissions: [String]
    var safety: String?
    var allowEverybody: Bool
    var install: (_ joltId: String, _ target: String) async -> String
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var joltId = ""
    @State private var everybody = false
    @State private var result: String?
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                Section { Text(summary) }
                Section("This grants") {
                    if permissions.isEmpty { Text("No account access").foregroundStyle(.secondary) }
                    ForEach(permissions, id: \.self) { Label($0, systemImage: "key") }
                }
                if let safety, !safety.isEmpty { Section("Safety") { Text(safety).font(.footnote) } }
                Section("Install for") {
                    Picker("Jolt", selection: $joltId) { ForEach(store.jolts) { Text($0.name).tag($0.id) } }
                    if allowEverybody { Toggle("Everybody (all my jolts)", isOn: $everybody) }
                }
                if let result { Section { Text(result).font(.footnote) } }
            }
            .navigationTitle(title).navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Install") {
                        Task { busy = true; result = await install(joltId, everybody ? "everybody" : "self"); busy = false }
                    }.disabled(busy || joltId.isEmpty)
                }
            }
            .onAppear { joltId = store.me?.mainJoltId ?? store.jolts.first?.id ?? "" }
        }
    }
}

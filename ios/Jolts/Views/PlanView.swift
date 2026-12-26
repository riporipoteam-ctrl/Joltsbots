import SwiftUI

struct PlanView: View {
    @EnvironmentObject private var store: AppStore
    @State private var invites: InvitesResponse?
    @State private var usage: UsageResponse?
    @State private var days = 1
    @State private var message: String?

    private var s2Active: Bool { store.me?.s2Active ?? false }
    private var perDay: Int { Int(invites?.economy?.creditsPerS2Day ?? store.config?.economy?.creditsPerS2Day ?? 0) }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text(s2Active ? "S2 active" : "S1 · free").font(.title2.bold())
                            Spacer()
                            Image(systemName: "bolt.fill").foregroundStyle(s2Active ? Color.yellow : .secondary)
                        }
                        if s2Active, let until = store.me?.s2Until, until > 0 {
                            (Text("Until ") + Text(until.asDate, style: .date)).font(.footnote).foregroundStyle(.secondary)
                        }
                        Text("S2 is never paid with money. Unlock it by inviting friends or spending earned credits.")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                    .listRowBackground(Color.clear)
                    .padding(14).glassChrome(RoundedRectangle(cornerRadius: 20, style: .continuous), tint: s2Active ? Color.yellow : .joltsAccent)
                }

                if let u = usage {
                    Section("Today") {
                        row("Requests used", "\(Int(u.usedToday ?? 0))")
                        row("Remaining", "\(Int(u.remainingToday ?? 0))")
                        if let q = u.queueDepth, q > 0 { row("Queue depth", "\(Int(q))") }
                    }
                }

                Section("Credits") {
                    row("Balance", "\(Int(invites?.credits ?? store.me?.credits ?? 0))")
                    Button(invites?.dailyRewardAvailable == true ? "Claim daily reward (+\(Int(store.config?.economy?.dailyCreditReward ?? 0)))" : "Daily reward claimed — back tomorrow") {
                        Task { do { let r = try await store.api.claimDaily(); message = "+\(Int(r.amount)) credits"; await load() } catch { message = error.localizedDescription } }
                    }.disabled(invites?.dailyRewardAvailable != true)
                    if perDay > 0 {
                        Stepper("Buy \(days) S2 day(s) · \(days * perDay) credits", value: $days, in: 1...30)
                        Button("Redeem credits for S2") {
                            Task { do { let r = try await store.api.redeemS2(days: days); message = "S2 extended \(Int(r.days ?? Double(days))) day(s)"; await store.refreshAll(); await load() } catch { message = error.localizedDescription } }
                        }.disabled(Int(invites?.credits ?? 0) < days * perDay)
                    }
                    ForEach((invites?.creditHistory ?? []).prefix(8)) { c in
                        HStack { Text(c.reason).font(.footnote); Spacer(); Text(c.delta >= 0 ? "+\(Int(c.delta))" : "\(Int(c.delta))").font(.footnote.monospacedDigit()).foregroundStyle(c.delta >= 0 ? Color.green : .red) }
                    }
                }

                Section("Invites") {
                    if let i = invites {
                        if let e = i.economy, let per = e.invitesPerReward, let d = e.inviteRewardDays {
                            Text("Every \(Int(per)) friend(s) who sign up with your link = \(Int(d)) S2 day(s).").font(.footnote).foregroundStyle(.secondary)
                        }
                        let link = inviteLink(i)
                        ShareLink(item: link) { Label("Share invite link", systemImage: "square.and.arrow.up") }
                        Text(link).font(.caption.monospaced()).textSelection(.enabled)
                        ForEach(i.invites) { inv in
                            HStack { Text(inv.invitedName ?? "Friend"); Spacer(); Text(inv.status).font(.caption).foregroundStyle(.secondary) }
                        }
                    } else { ProgressView() }
                }

                Section("Compare plans") {
                    if let s1 = store.config?.limits?["s1"], let s2 = store.config?.limits?["s2"] {
                        compare("Model", s1.modelName ?? "", s2.modelName ?? "")
                        compare("Jolts", "\(s1.jolts ?? 0)", "\(s2.jolts ?? 0)")
                        compare("Parallel tasks", "\(s1.parallelTasks ?? 0)", "\(s2.parallelTasks ?? 0)")
                        compare("Browsers at once", "\(s1.browsers ?? 0)", "\(s2.browsers ?? 0)")
                        compare("Routines", "\(s1.routines ?? 0)", "\(s2.routines ?? 0)")
                        compare("Connectors", "\(s1.connectors ?? 0)", "\(s2.connectors ?? 0)")
                        compare("Memory items", "\(s1.memoryItems ?? 0)", "\(s2.memoryItems ?? 0)")
                        compare("Daily requests", "\(s1.dailyRequests ?? 0)", "\(s2.dailyRequests ?? 0)")
                        compare("Max effort", s1.allowMaxEffort == true ? "Yes" : "No", s2.allowMaxEffort == true ? "Yes" : "No")
                    }
                }
                if let message { Section { Text(message).font(.footnote) } }
            }
            .scrollContentBackground(.hidden)
            .background(Color.joltsBG)
            .navigationTitle("S1 / S2")
            .task { await load() }
            .refreshable { await load() }
        }
    }

    private func inviteLink(_ i: InvitesResponse) -> String {
        if i.inviteUrl.hasPrefix("http") { return i.inviteUrl }
        return store.api.url(i.inviteUrl.isEmpty ? "/?invite=\(i.inviteCode)" : i.inviteUrl).absoluteString
    }

    private func row(_ k: String, _ v: String) -> some View { HStack { Text(k); Spacer(); Text(v).foregroundStyle(.secondary) } }
    private func compare(_ k: String, _ a: String, _ b: String) -> some View {
        HStack { Text(k).font(.footnote); Spacer(); Text(a).font(.footnote).frame(width: 80, alignment: .trailing); Text(b).font(.footnote.bold()).frame(width: 80, alignment: .trailing) }
    }

    private func load() async {
        invites = try? await store.api.invites()
        usage = try? await store.api.usage()
    }
}

struct SettingsView: View {
    @EnvironmentObject private var store: AppStore
    @State private var showServer = false

    var body: some View {
        NavigationStack {
            List {
                if let me = store.me {
                    Section("Account") {
                        Text(me.name).font(.headline)
                        Text(me.email).foregroundStyle(.secondary)
                    }
                }
                Section {
                    Button { showServer = true } label: {
                        HStack { Text("Server"); Spacer(); Text(store.baseURLString).foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle) }
                    }
                } header: { Text("Connection") } footer: {
                    Text("Change this if you run your own jolts backend.")
                }
                Section {
                    Label("Local alerts while the app is open or refreshing", systemImage: "bell.badge")
                } header: { Text("Notifications") } footer: {
                    Text("Remote push needs a paid Apple Developer account, which this build doesn't use. jolts checks for approvals and finished tasks while open and during iOS background refresh, then shows a local notification. Background refresh timing is up to iOS, so alerts can be late.")
                }
                Section {
                    Label("\(store.outbox.count) message(s) waiting to send", systemImage: "tray.and.arrow.up")
                } header: { Text("Offline") } footer: {
                    Text("Chats and tasks are saved on this device so you can read them offline. Messages you write offline send automatically when you reconnect.")
                }
                Section {
                    Text("Liquid Glass is used on iOS 26 and later. Turning on Reduce Transparency or Reduce Motion in iOS Settings → Accessibility switches jolts to solid surfaces and simpler motion.")
                        .font(.footnote).foregroundStyle(.secondary)
                } header: { Text("Appearance") }
                Section {
                    Text("Voice: tap the microphone on the keyboard to dictate into any message.").font(.footnote).foregroundStyle(.secondary)
                    Text("Account deletion, data export and privacy controls are in the web app.").font(.footnote).foregroundStyle(.secondary)
                }
                Section {
                    Button("Sign out", role: .destructive) { Task { await store.signOut() } }
                }
                Section {
                    Text("jolts for iOS \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")").font(.caption).foregroundStyle(.secondary)
                }
            }
            .scrollContentBackground(.hidden)
            .background(Color.joltsBG)
            .navigationTitle("Settings")
            .sheet(isPresented: $showServer) { ServerSheet().presentationDetents([.medium]) }
        }
    }
}

import SwiftUI

/// Account, settings and an honest list of what the iPhone build does not include yet.
struct ProfileView: View {
    @EnvironmentObject private var store: AppStore
    @State private var showSignOutConfirm = false
    @State private var editingName = false
    @State private var nameDraft = ""

    private var initial: String {
        let n = store.me?.name ?? "Y"
        return String(n.prefix(1)).uppercased()
    }

    var body: some View {
        NavigationStack {
            ZStack {
                AuroraBackground()
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        header
                        accountCard
                        notYetCard
                        Button(role: .destructive) { showSignOutConfirm = true } label: {
                            Label("Sign out", systemImage: "rectangle.portrait.and.arrow.right")
                        }
                        .buttonStyle(GhostButtonStyle())
                        .foregroundStyle(Color.danger)
                    }
                    .padding(.horizontal, 18)
                    .padding(.top, 6)
                    .padding(.bottom, 120)
                }
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(.hidden, for: .navigationBar)
            .confirmationDialog("Sign out of jolts?", isPresented: $showSignOutConfirm, titleVisibility: .visible) {
                Button("Sign out", role: .destructive) { store.signOut() }
                Button("Cancel", role: .cancel) {}
            }
            .alert("Your name", isPresented: $editingName) {
                TextField("Name", text: $nameDraft)
                Button("Save") {
                    let n = nameDraft.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !n.isEmpty { Task { await store.updateName(n) } }
                }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("This is how your team sees you.")
            }
        }
    }

    private var header: some View {
        HStack(spacing: 16) {
            ZStack {
                Circle().fill(Color.accentGradient).frame(width: 68, height: 68)
                Text(initial).font(.system(size: 28, weight: .heavy, design: .rounded)).foregroundStyle(.white)
            }
            VStack(alignment: .leading, spacing: 3) {
                Text(store.me?.name ?? "You").font(.system(size: 24, weight: .heavy, design: .rounded)).foregroundStyle(.white)
                Text(store.me?.email ?? "").font(.system(size: 13)).foregroundStyle(.white.opacity(0.5)).lineLimit(1)
            }
            Spacer(minLength: 0)
        }
        .padding(.top, 8)
    }

    private var accountCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionTitle(title: "Account")
            Button {
                nameDraft = store.me?.name ?? ""
                editingName = true
            } label: {
                HStack {
                    Text("Name").font(.system(size: 14, weight: .medium)).foregroundStyle(.white.opacity(0.75))
                    Spacer()
                    Text(store.me?.name ?? "—").font(.system(size: 14, weight: .semibold)).foregroundStyle(.white)
                    Image(systemName: "pencil").font(.system(size: 12, weight: .bold)).foregroundStyle(.white.opacity(0.4))
                }
            }
            .buttonStyle(.plain)
            Divider().overlay(Color.white.opacity(0.08))
            HStack {
                Text("Tier").font(.system(size: 14, weight: .medium)).foregroundStyle(.white.opacity(0.75))
                Spacer()
                Text(store.s2Active ? "S2 · \(store.s2DaysLeft) days left" : "S1 · free").font(.system(size: 14, weight: .semibold)).foregroundStyle(.white)
            }
            Divider().overlay(Color.white.opacity(0.08))
            HStack {
                Text("Credits").font(.system(size: 14, weight: .medium)).foregroundStyle(.white.opacity(0.75))
                Spacer()
                Text("\(store.credits)").font(.system(size: 14, weight: .semibold)).foregroundStyle(.white)
            }
            Divider().overlay(Color.white.opacity(0.08))
            HStack {
                Text("Jolts").font(.system(size: 14, weight: .medium)).foregroundStyle(.white.opacity(0.75))
                Spacer()
                Text("\(store.jolts.count)").font(.system(size: 14, weight: .semibold)).foregroundStyle(.white)
            }
            Text("jolts follows your iPhone's Reduce Motion and Reduce Transparency settings.")
                .font(.system(size: 11)).foregroundStyle(.white.opacity(0.4))
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 2)
        }
        .padding(16)
        .glassCard(radius: 24)
    }

    private var notYetCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionTitle(title: "Not on iPhone yet")
            Text("This build is the chat-first iOS app. These need the jolts server and are not faked here:")
                .font(.system(size: 13))
                .foregroundStyle(.white.opacity(0.55))
                .fixedSize(horizontal: false, vertical: true)
            notYet("Each jolt's own browser and computer, live view and take-over")
            notYet("Approval cards, audit log and the command loop guardrails")
            notYet("Connectors: Gmail, Calendar, Drive, GitHub, Notion, Slack, X and MCP")
            notYet("Skills store and routines")
            notYet("Code editor, live preview and the sandboxed runner")
            notYet("Memory, templates and push notifications")
        }
        .padding(16)
        .glassCard(radius: 24)
    }

    private func notYet(_ text: String) -> some View {
        HStack(alignment: .top, spacing: 9) {
            Image(systemName: "lock.fill").font(.system(size: 9, weight: .bold)).foregroundStyle(.white.opacity(0.35)).padding(.top, 3)
            Text(text).font(.system(size: 13, weight: .medium)).foregroundStyle(.white.opacity(0.65)).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
    }
}

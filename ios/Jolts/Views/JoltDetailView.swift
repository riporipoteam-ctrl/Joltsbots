import SwiftUI

enum DetailTab: String, CaseIterable, Identifiable {
    case details = "Details"
    case library = "Library"
    case computer = "Computer"
    var id: String { rawValue }
}

struct JoltDetailView: View {
    var joltId: String
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var tab: DetailTab = .details
    @State private var showAvatar = false
    @State private var name = ""
    @State private var role = ""
    @State private var personality = ""
    @State private var instructions = ""
    @State private var effortDefault: EffortLevel = .medium
    @State private var tier = "s1"
    @State private var pinned = false
    @State private var loaded = false
    @State private var saved = false
    @State private var confirmDelete = false

    private var jolt: Jolt? { store.jolt(joltId) }

    private var changed: Bool {
        guard let j = jolt else { return false }
        return name != (j.name)
            || role != (j.role ?? "")
            || personality != (j.personality ?? "")
            || instructions != (j.instructions ?? "")
            || effortDefault.rawValue != (j.effortDefault ?? "medium")
            || tier != (j.tier ?? "s1")
            || pinned != (j.pinned ?? false)
    }

    var body: some View {
        ZStack {
            AuroraBackground()
            ScrollView {
                VStack(spacing: 18) {
                    if let j = jolt {
                        header(j)
                        tabBar
                        switch tab {
                        case .details: detailsTab(j)
                        case .library: libraryTab(j)
                        case .computer: computerTab(j)
                        }
                    } else {
                        ProgressView().tint(.white).padding(.top, 60)
                    }
                }
                .padding(.horizontal, 18)
                .padding(.top, 6)
                .padding(.bottom, 40)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .navigationTitle(jolt?.name ?? "Jolt")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(.hidden, for: .navigationBar)
        .sheet(isPresented: $showAvatar) { if let j = jolt { AvatarPicker(jolt: j) } }
        .onAppear { populate() }
        .onChange(of: jolt?.id) { _, _ in populate() }
        .confirmationDialog("Delete \(jolt?.name ?? "jolt")?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Delete", role: .destructive) {
                if let j = jolt { Task { await store.deleteJolt(j); dismiss() } }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Its chat and messages are deleted too. This can't be undone.")
        }
    }

    // MARK: - header and tabs

    private func header(_ j: Jolt) -> some View {
        VStack(spacing: 10) {
            Button { showAvatar = true } label: {
                ZStack {
                    Circle().fill(Color.violet.opacity(0.22)).frame(width: 124, height: 124).blur(radius: 18)
                    AvatarView(spec: j.avatar ?? AvatarSpec(), size: 96, isMain: j.isMain ?? false)
                }
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Change avatar")
            Text(j.name).font(.system(size: 26, weight: .heavy, design: .rounded)).foregroundStyle(.white)
            HStack(spacing: 6) {
                if j.isMain == true {
                    Text("MAIN JOLT").font(.system(size: 9, weight: .heavy)).tracking(0.6)
                        .foregroundStyle(Color(hex: "1B0F3A")).padding(.horizontal, 8).padding(.vertical, 3)
                        .background(Capsule().fill(Color.violet))
                }
                TierBadge(tier: store.effectiveTier(for: j))
                StatusPill(state: store.joltStatus(j.id))
            }
            Text("Tap the avatar to restyle \(j.name).").font(.caption).foregroundStyle(.white.opacity(0.4))
        }
        .padding(.top, 4)
    }

    private var tabBar: some View {
        HStack(spacing: 4) {
            ForEach(DetailTab.allCases) { t in
                Button { withAnimation(.spring(response: 0.32, dampingFraction: 0.85)) { tab = t } } label: {
                    Text(t.rawValue)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(tab == t ? Color.white : Color.white.opacity(0.5))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 9)
                        .background(Capsule().fill(tab == t ? Color.white.opacity(0.14) : Color.clear))
                        .overlay(Capsule().strokeBorder(tab == t ? Color.white.opacity(0.18) : Color.clear, lineWidth: 1))
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(tab == t ? .isSelected : [])
            }
        }
        .padding(4)
        .background(Capsule().fill(Color.white.opacity(0.05)))
        .overlay(Capsule().strokeBorder(Color.white.opacity(0.08), lineWidth: 1))
    }

    // MARK: - Details tab

    @ViewBuilder private func detailsTab(_ j: Jolt) -> some View {
        VStack(spacing: 16) {
            VStack(alignment: .leading, spacing: 12) {
                fieldLabel("NAME")
                TextField("", text: $name, prompt: Text("Name").foregroundStyle(.white.opacity(0.3)))
                    .fieldStyle().foregroundStyle(.white)
                fieldLabel("ROLE")
                TextField("", text: $role, prompt: Text("e.g. Research and fact-checking").foregroundStyle(.white.opacity(0.3)))
                    .fieldStyle().foregroundStyle(.white)
                fieldLabel("PERSONALITY")
                TextField("", text: $personality, prompt: Text("e.g. Calm, direct, a little funny").foregroundStyle(.white.opacity(0.3)))
                    .fieldStyle().foregroundStyle(.white)
                fieldLabel("INSTRUCTIONS")
                TextField("", text: $instructions, prompt: Text("How should this jolt work?").foregroundStyle(.white.opacity(0.3)), axis: .vertical)
                    .lineLimit(4...12)
                    .fieldStyle().foregroundStyle(.white)
            }
            .padding(16)
            .glassCard(radius: 24)

            modelCard
            effortCard
            pinRow
            saveButton
            if j.isMain != true { deleteButton }
        }
    }

    private func fieldLabel(_ s: String) -> some View {
        Text(s).font(.system(size: 10, weight: .bold)).tracking(0.8).foregroundStyle(.white.opacity(0.42))
    }

    private var modelCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionTitle(title: "Model tier")
            HStack(spacing: 10) {
                tierOption("S1", subtitle: "Gemini Hydrogen", detail: "Free for everyone", active: tier == "s1", locked: false) { tier = "s1" }
                tierOption("S2", subtitle: "Gemini Helium", detail: store.s2Active ? "Active · \(store.s2DaysLeft) days left" : "Invites or credits", active: tier == "s2" && store.s2Active, locked: !store.s2Active) {
                    if store.s2Active { tier = "s2" } else { store.lastError = "Unlock S2 in Plan first — invite friends or earn credits." }
                }
            }
        }
        .padding(16)
        .glassCard(radius: 24)
    }

    private func tierOption(_ title: String, subtitle: String, detail: String, active: Bool, locked: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 5) {
                    Text(title).font(.system(size: 16, weight: .heavy))
                    if locked { Image(systemName: "lock.fill").font(.system(size: 9, weight: .bold)) }
                }
                Text(subtitle).font(.system(size: 12, weight: .semibold)).foregroundStyle(.white.opacity(0.62))
                Text(detail).font(.system(size: 10, weight: .medium)).foregroundStyle(.white.opacity(0.42))
            }
            .foregroundStyle(active ? Color.white : Color.white.opacity(locked ? 0.4 : 0.66))
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(12)
            .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(active ? Color.violet.opacity(0.30) : Color.white.opacity(0.05)))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(active ? Color.violet.opacity(0.9) : Color.white.opacity(0.08), lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(active ? .isSelected : [])
    }

    private var effortCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionTitle(title: "Default effort")
            HStack(spacing: 6) {
                ForEach(EffortLevel.allCases) { level in
                    Button {
                        if level == .max && !store.s2Active {
                            store.lastError = "Max is S2-only. Unlock S2 in Plan first."
                        } else {
                            effortDefault = level
                        }
                    } label: {
                        HStack(spacing: 4) {
                            if level == .max {
                                Image(systemName: "lock.fill").font(.system(size: 8, weight: .bold)).opacity(store.s2Active ? 0 : 0.7)
                            }
                            Text(level.label).font(.system(size: 12, weight: .semibold))
                        }
                        .foregroundStyle(effortDefault == level ? Color.white : Color.white.opacity(level == .max && !store.s2Active ? 0.32 : 0.6))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                        .background(Capsule().fill(effortDefault == level ? AnyShapeStyle(Color.accentGradient) : AnyShapeStyle(Color.white.opacity(0.06))))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Default effort \(level.label)")
                }
            }
            Text("Effort \(effortDefault.label): \(effortDefault.blurb)")
                .font(.system(size: 11, weight: .medium)).foregroundStyle(.white.opacity(0.45))
        }
        .padding(16)
        .glassCard(radius: 24)
    }

    private var pinRow: some View {
        Toggle(isOn: $pinned) {
            HStack(spacing: 10) {
                Image(systemName: "pin.fill").foregroundStyle(Color.violet)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Pin to top").font(.system(size: 15, weight: .semibold)).foregroundStyle(.white)
                    Text("Keep this jolt first in your roster.").font(.system(size: 12)).foregroundStyle(.white.opacity(0.45))
                }
            }
        }
        .tint(Color.violet)
        .padding(16)
        .glassCard(radius: 22)
    }

    private var saveButton: some View {
        Button {
            if let j = jolt { Task { await save(j) } }
        } label: {
            HStack(spacing: 8) {
                if saved && !changed { Image(systemName: "checkmark") }
                Text(saved && !changed ? "Saved" : "Save changes")
            }
        }
        .buttonStyle(PrimaryButtonStyle())
        .disabled(!changed)
    }

    private var deleteButton: some View {
        Button(role: .destructive) { confirmDelete = true } label: {
            Label("Delete \(jolt?.name ?? "jolt")", systemImage: "trash")
        }
        .buttonStyle(GhostButtonStyle())
        .foregroundStyle(Color.danger)
    }

    // MARK: - Library tab

    private func libraryTab(_ j: Jolt) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                ZStack {
                    RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Color.violet.opacity(0.18)).frame(width: 52, height: 52)
                    Image(systemName: "folder.fill").font(.title2).foregroundStyle(Color.violet)
                }
                VStack(alignment: .leading, spacing: 3) {
                    Text("Library").font(.system(size: 16, weight: .semibold)).foregroundStyle(.white)
                    Text("Pages, files and artifacts \(j.name) makes").font(.system(size: 12)).foregroundStyle(.white.opacity(0.5))
                }
                Spacer(minLength: 0)
            }
            Text("On this iPhone build replies live in chat. Files and pages a jolt creates in its workspace are not stored on the phone yet.")
                .font(.system(size: 13)).foregroundStyle(.white.opacity(0.55))
                .fixedSize(horizontal: false, vertical: true)
            Text("COMING LATER ON iOS").font(.system(size: 10, weight: .heavy)).tracking(1.0).foregroundStyle(.white.opacity(0.35))
        }
        .padding(16)
        .glassCard(radius: 24)
    }

    // MARK: - Computer tab

    private func computerTab(_ j: Jolt) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 6) {
                Circle().fill(Color.rose.opacity(0.8)).frame(width: 8, height: 8)
                Circle().fill(Color.amber.opacity(0.8)).frame(width: 8, height: 8)
                Circle().fill(Color.aqua.opacity(0.8)).frame(width: 8, height: 8)
                Spacer()
                Text("\(j.name)'s computer").font(.system(size: 11, weight: .semibold)).foregroundStyle(.white.opacity(0.45))
            }
            Text("Sleeping").font(.system(size: 24, weight: .heavy, design: .rounded)).foregroundStyle(.white)
            Text("Every jolt gets its own isolated browser and workspace on the jolts server — its own logins, cookies and files — and you can take over live when it needs a password or a CAPTCHA.")
                .font(.system(size: 13)).foregroundStyle(.white.opacity(0.55))
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 8) {
                lockedChip("Live view")
                lockedChip("Take-over")
                lockedChip("Approvals")
            }
            Text("COMING LATER ON iOS — runs on the jolts server, not on the phone").font(.system(size: 10, weight: .heavy)).tracking(0.8).foregroundStyle(.white.opacity(0.35))
        }
        .padding(16)
        .glassCard(radius: 24)
    }

    private func lockedChip(_ s: String) -> some View {
        HStack(spacing: 4) {
            Image(systemName: "lock.fill").font(.system(size: 8, weight: .bold))
            Text(s).font(.system(size: 11, weight: .semibold))
        }
        .foregroundStyle(.white.opacity(0.45))
        .padding(.horizontal, 9).padding(.vertical, 6)
        .background(Capsule().fill(Color.white.opacity(0.06)))
    }

    // MARK: - state

    private func populate() {
        guard !loaded, let j = jolt else { return }
        name = j.name
        role = j.role ?? ""
        personality = j.personality ?? ""
        instructions = j.instructions ?? ""
        effortDefault = store.effortDefault(for: j)
        tier = j.tier ?? "s1"
        pinned = j.pinned ?? false
        loaded = true
    }

    private func save(_ j: Jolt) async {
        var updated = j
        let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        updated.name = trimmedName.isEmpty ? j.name : trimmedName
        updated.role = role.trimmingCharacters(in: .whitespacesAndNewlines)
        updated.personality = personality.trimmingCharacters(in: .whitespacesAndNewlines)
        updated.instructions = instructions.trimmingCharacters(in: .whitespacesAndNewlines)
        updated.effortDefault = (effortDefault == .max && !store.s2Active) ? "high" : effortDefault.rawValue
        updated.tier = (tier == "s2" && store.s2Active) ? "s2" : "s1"
        updated.pinned = pinned
        await store.saveJolt(updated)
        saved = true
    }
}

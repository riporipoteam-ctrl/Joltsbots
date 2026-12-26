import SwiftUI

struct JoltDetailView: View {
    var joltId: String
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var showAvatar = false
    @State private var name = ""
    @State private var role = ""
    @State private var instructions = ""
    @State private var loaded = false
    @State private var saved = false
    @State private var confirmDelete = false

    private var jolt: Jolt? { store.jolt(joltId) }
    private var changed: Bool {
        guard let j = jolt else { return false }
        return name != (j.name) || role != (j.role ?? "") || instructions != (j.instructions ?? "")
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                if let j = jolt {
                    VStack(spacing: 10) {
                        Button { showAvatar = true } label: {
                            AvatarView(spec: j.avatar ?? AvatarSpec(), size: 92, isMain: j.isMain ?? false)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Change avatar")
                        Text(j.name).font(.title2.bold())
                        if j.isMain == true {
                            Text("MAIN JOLT")
                                .font(.system(size: 10, weight: .bold))
                                .foregroundStyle(Color.joltsAccent)
                                .padding(.horizontal, 8).padding(.vertical, 3)
                                .background(Capsule().fill(Color.joltsAccentSoft))
                        }
                        Text("Tap the avatar to change how \(j.name) looks.")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    .padding(.top, 8)

                    VStack(alignment: .leading, spacing: 14) {
                        labelled("Name") {
                            TextField("Name", text: $name).fieldStyle()
                        }
                        labelled("Role") {
                            TextField("e.g. Research and fact-checking", text: $role).fieldStyle()
                        }
                        labelled("Instructions") {
                            TextField("How should this jolt work?", text: $instructions, axis: .vertical)
                                .lineLimit(4...12)
                                .fieldStyle()
                        }
                        Button {
                            Task { await save(j) }
                        } label: {
                            HStack(spacing: 8) {
                                if saved && !changed { Image(systemName: "checkmark") }
                                Text(saved && !changed ? "Saved" : "Save changes")
                            }
                        }
                        .buttonStyle(PrimaryButtonStyle())
                        .disabled(!changed)
                    }
                    .padding(16)
                    .cardSurface(radius: 22)

                    if j.isMain != true {
                        Button(role: .destructive) {
                            confirmDelete = true
                        } label: {
                            Label("Delete \(j.name)", systemImage: "trash")
                                .font(.subheadline.weight(.semibold))
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 13)
                                .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(Color.joltsCard))
                                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Color.joltsStroke, lineWidth: 1))
                        }
                        .buttonStyle(.plain)
                    }
                } else {
                    ProgressView().padding(.top, 60)
                }
            }
            .padding(.horizontal, 18)
            .padding(.bottom, 28)
        }
        .background(Color.joltsBG)
        .navigationTitle(jolt?.name ?? "Jolt")
        .navigationBarTitleDisplayMode(.inline)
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

    @ViewBuilder
    private func labelled<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.caption.weight(.semibold)).foregroundStyle(.secondary).textCase(.uppercase)
            content()
        }
    }

    private func populate() {
        guard !loaded, let j = jolt else { return }
        name = j.name; role = j.role ?? ""; instructions = j.instructions ?? ""; loaded = true
    }

    private func save(_ j: Jolt) async {
        var updated = j
        updated.name = name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? j.name : name.trimmingCharacters(in: .whitespacesAndNewlines)
        updated.role = role.trimmingCharacters(in: .whitespacesAndNewlines)
        updated.instructions = instructions.trimmingCharacters(in: .whitespacesAndNewlines)
        await store.saveJolt(updated)
        saved = true
    }
}

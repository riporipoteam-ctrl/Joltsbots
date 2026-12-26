import SwiftUI

struct RoutinesView: View {
    @EnvironmentObject private var store: AppStore
    @State private var routines: [RoutineView] = []
    @State private var limits: TierLimits?
    @State private var showNew = false

    var body: some View {
        NavigationStack {
            List {
                if let l = limits {
                    Text("\(routines.count) of \(l.routines ?? 0) routines on \(l.label ?? "your plan")").font(.footnote).foregroundStyle(.secondary)
                }
                if routines.isEmpty { Text("No routines yet. Give a jolt a recurring job.").foregroundStyle(.secondary) }
                ForEach(routines) { r in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            AvatarView(spec: r.joltAvatar, size: 28)
                            VStack(alignment: .leading) {
                                Text(r.name).font(.headline)
                                Text("\(r.joltName ?? "") · \(r.schedule.replacingOccurrences(of: "_", with: " "))").font(.caption).foregroundStyle(.secondary)
                            }
                            Spacer()
                            Toggle("", isOn: Binding(get: { r.enabled }, set: { on in Task { _ = try? await store.api.setRoutineEnabled(r.id, on); await load() } }))
                                .labelsHidden().accessibilityLabel(r.enabled ? "Pause routine" : "Resume routine")
                        }
                        Text(r.prompt).font(.footnote).foregroundStyle(.secondary).lineLimit(2)
                        ForEach(Array((r.runs ?? []).suffix(3).reversed())) { run in
                            HStack(spacing: 6) {
                                Image(systemName: run.status == "success" ? "checkmark.circle" : run.status == "failed" ? "xmark.circle" : "clock")
                                    .foregroundStyle(run.status == "success" ? Color.green : run.status == "failed" ? Color.red : .blue)
                                Text(run.at.asDate.formatted(date: .abbreviated, time: .shortened))
                                if let m = run.model { Text(m).foregroundStyle(.secondary) }
                                if let e = run.error { Text(e).foregroundStyle(.red).lineLimit(1) }
                            }.font(.caption2)
                        }
                    }
                    .swipeActions {
                        Button("Delete", role: .destructive) { Task { _ = try? await store.api.deleteRoutine(r.id); await load() } }
                        Button("Run now") { Task { do { _ = try await store.api.runRoutine(r.id) } catch { store.lastError = error.localizedDescription }; await load() } }.tint(.blue)
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Color.joltsBG)
            .navigationTitle("Routines")
            .toolbar { Button { showNew = true } label: { Image(systemName: "plus") }.accessibilityLabel("New routine") }
            .sheet(isPresented: $showNew) { NewRoutineSheet { await load() } }
            .task { await load() }
            .refreshable { await load() }
        }
    }

    private func load() async {
        if let r = try? await store.api.routines() { routines = r.routines; limits = r.limits }
    }
}

struct NewRoutineSheet: View {
    var done: () async -> Void
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var joltId = ""
    @State private var schedule = "daily_08:00"
    @State private var prompt = ""
    @State private var error: String?
    private let schedules = ["every_15m", "hourly", "every_3h", "every_6h", "every_12h", "daily_08:00", "daily_20:00", "weekly_mon_09:00"]

    var body: some View {
        NavigationStack {
            Form {
                TextField("Name", text: $name)
                Picker("Jolt", selection: $joltId) { ForEach(store.jolts) { Text($0.name).tag($0.id) } }
                Picker("Schedule", selection: $schedule) { ForEach(schedules, id: \.self) { Text($0.replacingOccurrences(of: "_", with: " ")).tag($0) } }
                Section("What should it do?") { TextField("e.g. Summarise new GitHub issues", text: $prompt, axis: .vertical).lineLimit(3...8) }
                Section { Text("Schedules run on the server's clock while the server is up. Each run uses your daily quota.").font(.caption).foregroundStyle(.secondary) }
                if let error { Text(error).foregroundStyle(.red) }
            }
            .navigationTitle("New routine").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Create") {
                        Task {
                            do { _ = try await store.api.createRoutine(joltId: joltId, name: name, schedule: schedule, prompt: prompt); await done(); dismiss() }
                            catch { self.error = error.localizedDescription }
                        }
                    }.disabled(name.isEmpty || prompt.isEmpty || joltId.isEmpty)
                }
            }
            .onAppear { joltId = store.jolts.first?.id ?? "" }
        }
    }
}
